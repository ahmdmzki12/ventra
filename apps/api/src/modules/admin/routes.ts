import { rm } from "node:fs/promises";
import { isIP } from "node:net";
import type { FastifyInstance, FastifyReply } from "fastify";
import { isPlan, PLAN_MONTHLY_MISSIONS, planLimit } from "@ventra/shared";
import { z } from "zod";
import { llmConfigured, searchConfigured } from "../../config/env.js";
import type { Mission, User } from "../../db/schema.js";
import { EMAIL } from "../../lib/email-check.js";
import { ApiError } from "../../lib/errors.js";
import { parseBody } from "../../lib/http.js";
import { KIND_HELP, MailError } from "../../lib/mailer.js";
import { InvalidTransition, isStatus, S, transition } from "../../pipeline/state.js";
import type { Services } from "../../services.js";
import { linkBase } from "../auth/emails.js";
import { sendReset, sendVerification } from "../auth/emails.js";
import { adminUser } from "../auth/session.js";
import { missionView } from "../missions/routes.js";

// Admin page API (port of the Python /api/v1/admin/*). Every route: verified account with role admin.

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** What the admin page may see about an account: never password or token hashes. */
export function adminUserView(u: User & { missions?: number }) {
  return {
    id: u.id,
    email: u.isGuest ? null : u.email,
    name: u.name,
    is_guest: u.isGuest,
    plan: u.plan,
    role: u.role || "user",
    email_verified: u.emailVerified,
    created_at: iso(u.createdAt),
    last_login_at: iso(u.lastLoginAt),
    onboarded: !!u.onboardedAt,
    goal: u.goal,
    missions: u.missions ?? null,
    created_ip: u.createdIp,
    last_ip: u.lastIp,
    has_password: !!u.pwHash,
  };
}

const auditView = (e: {
  id: number;
  at: Date;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  targetId: string | null;
  targetEmail: string | null;
  detail: Record<string, unknown> | null;
  ip: string | null;
}) => ({
  id: e.id,
  at: e.at.toISOString(),
  action: e.action,
  actor_id: e.actorId,
  actor_email: e.actorEmail,
  target_id: e.targetId,
  target_email: e.targetEmail,
  detail: e.detail,
  ip: e.ip,
});

const text = (max: number) => z.string().default("").transform((v) => v.trim().slice(0, max));
const num = z.coerce.number().int().catch(0).default(0);
const Page = z.object({
  q: text(120),
  kind: text(20),
  status: text(32),
  offset: num.transform((v) => Math.max(0, v)),
  limit: z.coerce.number().int().catch(25).default(25).transform((v) => Math.max(1, Math.min(v || 25, 100))),
});
const AuditQuery = z.object({ action: text(40), q: text(120), before: num });
const PlanBody = z.object({ plan: z.string().max(20) });
const DeleteBody = z.object({ confirm_email: z.string().max(300).default("") });
const IpBody = z.object({ ip: z.string().max(100), reason: z.string().max(1000).nullish() });
const CleanupBody = z.object({
  older_days: z.union([z.coerce.number().int().min(0), z.literal(""), z.null()]).optional(),
  ip: z.string().max(100).nullish(),
  without_missions: z.boolean().optional(),
});
const TestEmailBody = z.object({ to: z.string().max(300).nullish() });

function validIp(v: string): string {
  const ip = v.trim();
  if (!isIP(ip)) throw new ApiError("INVALID_INPUT", "Alamat IP tidak valid.", 422);
  return ip.toLowerCase();
}

/** CSV for spreadsheets: BOM for Excel, and text that starts like a formula (=, +, -, @) is neutralised. */
function csv(reply: FastifyReply, name: string, header: string[], rows: unknown[][]) {
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : typeof v === "boolean" ? (v ? "1" : "0") : String(v);
    if (typeof v === "string" && /^[=+\-@]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  return reply
    .header("content-type", "text/csv; charset=utf-8")
    .header("content-disposition", `attachment; filename="${name}"`)
    .header("cache-control", "no-store")
    .send("\ufeff" + body);
}

async function removeFiles(paths: string[]) {
  await Promise.all(paths.map((p) => rm(p, { force: true })));
}

export async function adminRoutes(app: FastifyInstance, { services: s }: { services: Services }): Promise<void> {
  const A = "/api/v1/admin";

  async function target(uid: string): Promise<User> {
    const u = await s.repo.getUser(uid);
    if (!u) throw new ApiError("NOT_FOUND", "User tidak ditemukan.", 404);
    return u;
  }

  async function mission(mid: string): Promise<Mission> {
    const m = await s.repo.getMissionAny(mid);
    if (!m) throw new ApiError("NOT_FOUND", "Misi tidak ditemukan.", 404);
    return m;
  }

  const ownerOf = async (m: Mission) => (await s.repo.getUser(m.owner)) ?? null;

  app.get(`${A}/stats`, async (req) => {
    await adminUser(s, req);
    return s.repo.adminStats();
  });

  // ---- users ----
  app.get(`${A}/users`, async (req) => {
    await adminUser(s, req);
    const p = parseBody(Page, req.query);
    const { total, rows } = await s.repo.adminUsers({ q: p.q || undefined, kind: p.kind || undefined, offset: p.offset, limit: p.limit });
    return { total, users: rows.map(adminUserView) };
  });

  app.get<{ Params: { uid: string } }>(`${A}/users/:uid`, async (req) => {
    await adminUser(s, req);
    const u = await target(req.params.uid);
    return {
      user: adminUserView({ ...u, missions: await s.repo.countMissions(u.id) }),
      ip_blocked: { created: await s.repo.ipBlocked(u.createdIp), last: await s.repo.ipBlocked(u.lastIp) },
      usage: { used: await s.repo.countStartedThisMonth(u.id), limit: planLimit(u.plan) },
      missions: (await s.repo.listMissions(u.id, 20)).map(missionView),
      activity: (await s.repo.listAudit({ userId: u.id, limit: 30 })).map(auditView),
    };
  });

  app.delete<{ Params: { uid: string } }>(`${A}/users/:uid`, async (req) => {
    const admin = await adminUser(s, req);
    const u = await target(req.params.uid);
    if (u.id === admin.id) throw new ApiError("FORBIDDEN", "Anda tidak bisa menghapus akun Anda sendiri.", 403);
    if (u.role === "admin") {
      throw new ApiError("FORBIDDEN", "Akun admin tidak bisa dihapus dari sini. Cabut perannya dulu (ADMIN_EMAILS atau CLI).", 403);
    }
    const { confirm_email } = parseBody(DeleteBody, req.body);
    if (confirm_email.trim().toLowerCase() !== (u.email || "").toLowerCase()) {
      throw new ApiError("CONFIRMATION_MISMATCH", "Email konfirmasi tidak cocok.", 422);
    }
    const n = await s.repo.countMissions(u.id);
    await removeFiles(await s.repo.deleteUser(u.id));
    await s.audit("admin.user_deleted", req, admin, u, { missions_deleted: n });
    return { ok: true };
  });

  app.post<{ Params: { uid: string } }>(`${A}/users/:uid/plan`, async (req) => {
    const admin = await adminUser(s, req);
    const u = await target(req.params.uid);
    const { plan } = parseBody(PlanBody, req.body);
    if (!isPlan(plan)) throw new ApiError("INVALID_INPUT", "Paket tidak dikenal.", 422);
    await s.repo.setPlanById(u.id, plan);
    await s.audit("admin.plan_changed", req, admin, u, { old: u.plan, new: plan });
    return { user: adminUserView(await target(u.id)) };
  });

  app.post<{ Params: { uid: string } }>(`${A}/users/:uid/verify`, async (req) => {
    const admin = await adminUser(s, req);
    const u = await target(req.params.uid);
    await s.repo.markVerified(u.id);
    await s.audit("admin.user_verified", req, admin, u);
    return { user: adminUserView(await target(u.id)) };
  });

  app.post<{ Params: { uid: string } }>(`${A}/users/:uid/resend`, async (req) => {
    const admin = await adminUser(s, req);
    const u = await target(req.params.uid);
    if (u.emailVerified || u.isGuest) throw new ApiError("INVALID_STATE", "Akun ini sudah terverifikasi.", 409);
    try {
      await sendVerification(s, u);
    } catch (e) {
      if (e instanceof MailError) throw new ApiError("EMAIL_FAILED", e.message, 502, { kind: e.kind });
      throw e;
    }
    await s.audit("admin.verify_resent", req, admin, u);
    return { ok: true };
  });

  app.post<{ Params: { uid: string } }>(`${A}/users/:uid/revoke`, async (req) => {
    const admin = await adminUser(s, req);
    const u = await target(req.params.uid);
    if (u.id === admin.id) throw new ApiError("FORBIDDEN", "Gunakan tombol Keluar untuk akun Anda sendiri.", 403);
    const n = await s.repo.revokeSessions(u.id);
    await s.audit("admin.sessions_revoked", req, admin, u, { sessions: n });
    return { ok: true, sessions: n };
  });

  app.post<{ Params: { uid: string } }>(`${A}/users/:uid/reset-link`, async (req) => {
    const admin = await adminUser(s, req);
    const u = await target(req.params.uid);
    if (u.isGuest) throw new ApiError("INVALID_STATE", "Akun tamu tidak punya email.", 409);
    try {
      await sendReset(s, u);
    } catch (e) {
      if (e instanceof MailError) throw new ApiError("EMAIL_FAILED", e.message, 502, { kind: e.kind });
      throw e;
    }
    await s.audit("admin.reset_sent", req, admin, u);
    return { ok: true };
  });

  // ---- IP blocks & guests ----
  app.get(`${A}/ip-blocks`, async (req) => {
    await adminUser(s, req);
    const blocks = (await s.repo.listIpBlocks()).map((b) => ({ ip: b.ip, reason: b.reason, created_at: iso(b.createdAt), created_by: b.createdBy }));
    return { blocks, guest_ips: await s.repo.guestIps(), your_ip: req.ip };
  });

  app.post(`${A}/ip-blocks`, async (req) => {
    const admin = await adminUser(s, req);
    const b = parseBody(IpBody, req.body);
    const ip = validIp(b.ip);
    if (ip === req.ip) throw new ApiError("FORBIDDEN", "Itu IP Anda sendiri — memblokirnya akan mengunci Anda keluar.", 403);
    const reason = (b.reason ?? "").trim().slice(0, 200) || null;
    await s.repo.addIpBlock(ip, reason, admin.email);
    await s.audit("admin.ip_blocked", req, admin, null, { ip_address: ip, reason });
    return { ok: true };
  });

  app.delete<{ Params: { ip: string } }>(`${A}/ip-blocks/:ip`, async (req) => {
    const admin = await adminUser(s, req);
    const ip = validIp(req.params.ip);
    if (!(await s.repo.removeIpBlock(ip))) throw new ApiError("NOT_FOUND", "IP ini tidak sedang diblokir.", 404);
    await s.audit("admin.ip_unblocked", req, admin, null, { ip_address: ip });
    return { ok: true };
  });

  app.post(`${A}/guests/cleanup`, async (req) => {
    const admin = await adminUser(s, req);
    const b = parseBody(CleanupBody, req.body);
    const days = b.older_days === "" || b.older_days === null || b.older_days === undefined ? null : b.older_days;
    const ids = await s.repo.guestIds({ olderDays: days, ip: b.ip || null, withoutMissions: !!b.without_missions });
    for (const id of ids) await removeFiles(await s.repo.deleteUser(id));
    await s.audit("admin.guests_deleted", req, admin, null, { count: ids.length, ip_address: b.ip || null });
    return { ok: true, deleted: ids.length };
  });

  // ---- system status & email test (no secret values, only whether they are set) ----
  app.get(`${A}/system`, async (req) => {
    await adminUser(s, req);
    const c = s.config;
    return {
      app_env: c.NODE_ENV,
      public_base_url: c.PUBLIC_BASE_URL,
      link_base: linkBase(s),
      llm: {
        configured: llmConfigured(c),
        provider: c.LLM_PROVIDER || null,
        model: c.LLM_TEXT_MODEL || null,
        vision_model: c.LLM_VISION_MODEL || null,
        fallbacks: c.LLM_FALLBACK_MODELS.split(",").map((m) => m.trim()).filter(Boolean),
      },
      search: { configured: searchConfigured(c), provider: c.SEARCH_PROVIDER || null },
      email: {
        mode: s.mailer.dev ? "dev" : "smtp",
        describe: s.mailer.describe,
        smtp_host: c.SMTP_HOST || null,
        smtp_port: c.SMTP_PORT,
        smtp_user: c.SMTP_USER || null,
        password_set: !!c.SMTP_PASSWORD,
        from: c.MAIL_FROM || c.SMTP_USER || null,
        dns_check: c.EMAIL_DNS_CHECK,
      },
      oauth: { google: s.oauth.configured("google"), apple: s.oauth.configured("apple") },
      limits: {
        plans: PLAN_MONTHLY_MISSIONS,
        guest_missions: c.GUEST_MISSIONS,
        guest_per_ip_days: c.GUEST_PER_IP_DAYS,
        verify_hours: c.EMAIL_VERIFY_HOURS,
        reset_minutes: c.PASSWORD_RESET_MINUTES,
        session_days: c.SESSION_DAYS,
      },
      queue: { concurrency: c.MISSION_CONCURRENCY, smart_agent: c.SMART_AGENT },
      your_ip: req.ip,
    };
  });

  app.post(`${A}/test-email`, async (req) => {
    const admin = await adminUser(s, req);
    const to = (parseBody(TestEmailBody, req.body).to || admin.email).trim().toLowerCase();
    if (!EMAIL.test(to)) throw new ApiError("INVALID_INPUT", "Email tujuan tidak valid.", 422);
    const body =
      "Halo,\n\nIni adalah email uji coba yang dikirim dari panel admin Ventra. Jika Anda menerima pesan ini, layanan pengiriman email " +
      "telah terkonfigurasi dengan benar dan siap digunakan.\n\nTidak ada tindakan yang perlu Anda lakukan.\n\n" +
      "— Tim Ventra · From Complexity to Clarity.";
    try {
      await s.mailer.send(to, "Email uji coba - Ventra", body, null);
    } catch (e) {
      const err = e instanceof MailError ? e : new MailError("smtp", String(e));
      await s.repo.logError("email", `test: ${KIND_HELP[err.kind] ?? err.kind}`, null, admin.id);
      await s.audit("admin.test_email", req, admin, { email: to }, { ok: false, reason: err.kind });
      throw new ApiError("EMAIL_FAILED", err.message, 502, { kind: err.kind });
    }
    await s.audit("admin.test_email", req, admin, { email: to }, { ok: true });
    return { ok: true, to, dev: s.mailer.dev };
  });

  // ---- CSV exports ----
  app.get(`${A}/export/users.csv`, async (req, reply) => {
    await adminUser(s, req);
    const { kind } = parseBody(Page, req.query);
    const { rows } = await s.repo.adminUsers({ kind: kind || undefined, offset: 0, limit: 100_000 });
    return csv(
      reply,
      "ventra-users.csv",
      ["id", "email", "nama", "tamu", "admin", "terverifikasi", "paket", "misi", "daftar", "login_terakhir", "ip_daftar", "ip_terakhir"],
      rows.map((u) => [
        u.id,
        u.isGuest ? null : u.email,
        u.name,
        u.isGuest,
        u.role === "admin",
        u.emailVerified,
        u.plan,
        u.missions,
        u.createdAt,
        u.lastLoginAt,
        u.createdIp,
        u.lastIp,
      ]),
    );
  });

  app.get(`${A}/export/audit.csv`, async (req, reply) => {
    await adminUser(s, req);
    const q = parseBody(AuditQuery, req.query);
    const rows = await s.repo.listAudit({ action: q.action || undefined, q: q.q || undefined, limit: 20_000 });
    return csv(
      reply,
      "ventra-log-aktivitas.csv",
      ["id", "waktu", "aktivitas", "pelaku", "target", "detail", "ip"],
      rows.map((e) => [e.id, e.at, e.action, e.actorEmail, e.targetEmail, e.detail ? JSON.stringify(e.detail) : "", e.ip]),
    );
  });

  // ---- missions ----
  app.get(`${A}/missions`, async (req) => {
    await adminUser(s, req);
    const p = parseBody(Page, req.query);
    const { total, rows } = await s.repo.adminMissions({ status: p.status || undefined, q: p.q || undefined, offset: p.offset, limit: p.limit });
    return { total, missions: rows.map((r) => ({ ...missionView(r.mission), owner: r.mission.owner, owner_email: r.ownerEmail })) };
  });

  app.get<{ Params: { mid: string } }>(`${A}/missions/:mid`, async (req) => {
    await adminUser(s, req);
    const m = await mission(req.params.mid);
    const owner = await ownerOf(m);
    const r = await s.repo.getReport(m.id);
    return {
      mission: { ...missionView(m), owner: m.owner, owner_email: owner?.email ?? null },
      events: (await s.repo.listEvents(m.id, 0, 5000)).slice(-200),
      report: r && m.status === S.COMPLETED ? r.report : null,
      validation: r?.validation ?? null,
    };
  });

  app.post<{ Params: { mid: string } }>(`${A}/missions/:mid/retry`, async (req, reply) => {
    const admin = await adminUser(s, req);
    const m = await mission(req.params.mid);
    if (m.status !== S.FAILED) throw new ApiError("INVALID_STATE_TRANSITION", "Hanya misi yang gagal yang bisa dijalankan ulang.", 409);
    if (!s.providers.llm || !s.providers.search) {
      throw new ApiError("PROVIDER_NOT_CONFIGURED", "Layanan AI atau pencarian belum dikonfigurasi di server.", 503);
    }
    if (!(await s.repo.resetForRetry(m.id))) throw new ApiError("INVALID_STATE_TRANSITION", "Status misi berubah; coba lagi.", 409);
    s.queue.kick();
    await s.audit("admin.mission_retried", req, admin, await ownerOf(m), { mission: m.id });
    return reply.code(202).send({ ok: true });
  });

  app.post<{ Params: { mid: string } }>(`${A}/missions/:mid/cancel`, async (req) => {
    const admin = await adminUser(s, req);
    const m = await mission(req.params.mid);
    try {
      if (!isStatus(m.status)) throw new InvalidTransition(`${m.status} -> cancelled is not allowed`);
      transition(m.status, S.CANCELLED);
    } catch (e) {
      throw new ApiError("INVALID_STATE_TRANSITION", (e as Error).message, 409);
    }
    if (!(await s.repo.trySetStatus(m.id, [m.status], S.CANCELLED))) {
      throw new ApiError("INVALID_STATE_TRANSITION", "Status misi berubah; coba lagi.", 409);
    }
    await s.audit("admin.mission_cancelled", req, admin, await ownerOf(m), { mission: m.id });
    return { ok: true };
  });

  // ---- logs ----
  app.get(`${A}/audit`, async (req) => {
    await adminUser(s, req);
    const q = parseBody(AuditQuery, req.query);
    const rows = await s.repo.listAudit({ action: q.action || undefined, q: q.q || undefined, before: q.before || undefined, limit: 50 });
    return { entries: rows.map(auditView) };
  });

  app.get(`${A}/errors`, async (req) => {
    await adminUser(s, req);
    const { before } = parseBody(AuditQuery, req.query);
    const rows = await s.repo.listErrors({ before: before || undefined, limit: 50 });
    return { errors: rows.map((e) => ({ ...e, at: e.at.toISOString() })) };
  });
}
