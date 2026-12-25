import { curLang, tx } from "../../lib/i18n.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { hasFeatureAccess, missionsRemaining, PLAN_MONTHLY_MISSIONS } from "@ventra/shared";
import { z } from "zod";
import { missingProviders } from "../../config/env.js";
import type { Mission, User } from "../../db/schema.js";
import { ApiError } from "../../lib/errors.js";
import { parseBody } from "../../lib/http.js";
import { MailError } from "../../lib/mailer.js";
import { actionState, emailText } from "../../pipeline/actions.js";
import { InvalidTransition, isStatus, S, transition } from "../../pipeline/state.js";
import type { Services } from "../../services.js";
import { linkBase, mailOrLog } from "../auth/emails.js";
import { currentUser } from "../auth/session.js";
import { actionDecision, businessStarterInput, missionCreate, smartPurchaseInput } from "./schemas.js";

export function missionView(m: Mission) {
  return {
    id: m.id,
    type: m.type,
    status: m.status,
    input: m.input,
    failure_reason: m.failureReason,
    question: m.question,
    created_at: m.createdAt.toISOString(),
    started_at: m.startedAt ? m.startedAt.toISOString() : null,
  };
}

const AfterQuery = z.object({ after: z.coerce.number().int().min(0).default(0) });
const InputBody = z.record(z.string(), z.unknown());

/** The mission's link in emails and in the app (browser route of the web app). */
export const missionLink = (s: Services, mid: string) => `${linkBase(s)}/missions/${mid}`;

export async function missionRoutes(app: FastifyInstance, { services: s }: { services: Services }): Promise<void> {
  async function own(req: FastifyRequest, mid: string): Promise<{ u: User; m: Mission }> {
    const u = await currentUser(s, req);
    const m = await s.repo.getMission(u.id, mid); // another user's mission looks exactly like a missing one
    if (!m || !hasFeatureAccess(u.goal, m.type, !!u.onboardedAt)) throw new ApiError("NOT_FOUND", "Misi tidak ditemukan.", 404);
    return { u, m };
  }

  function requireProviders() {
    if (!s.providers.llm || !s.providers.search) {
      throw new ApiError("PROVIDER_NOT_CONFIGURED", "Layanan AI atau pencarian belum dikonfigurasi di server.", 503, {
        missing: missingProviders(s.config),
      });
    }
  }

  /** Quota is checked (and used) only the first time a mission starts; resuming or retrying is free. */
  async function launch(u: User, m: Mission) {
    requireProviders();
    if (!m.startedAt) {
      if (u.isGuest) {
        if ((await s.repo.countGuestMissions(u.id)) >= s.config.GUEST_MISSIONS) {
          throw new ApiError(
            "GUEST_LIMIT",
            `Akun tamu hanya bisa menjalankan ${s.config.GUEST_MISSIONS} misi. Daftar gratis untuk 5 misi per bulan.`,
            429,
            { limit: s.config.GUEST_MISSIONS },
          );
        }
      } else if (missionsRemaining(u.plan, await s.repo.countStartedThisMonth(u.id)) <= 0) {
        throw new ApiError("QUOTA_EXCEEDED", "Batas misi bulanan Anda sudah tercapai.", 429, {
          plan: u.plan,
          limit: PLAN_MONTHLY_MISSIONS[u.plan as keyof typeof PLAN_MONTHLY_MISSIONS] ?? 0,
        });
      }
    }
    if (!(await s.repo.trySetStatus(m.id, [S.DRAFT, S.WAITING_FOR_INPUT], S.PLANNING))) {
      throw new ApiError("INVALID_STATE_TRANSITION", `Misi dengan status ${m.status} tidak dapat dijalankan.`, 409);
    }
    await s.repo.markStarted(m.id);
    s.queue.kick();
  }

  app.post("/api/v1/missions", async (req, reply) => {
    const u = await currentUser(s, req);
    const body = parseBody(missionCreate, req.body);
    if (!hasFeatureAccess(u.goal, body.type, !!u.onboardedAt)) {
      throw new ApiError("FORBIDDEN", "Fitur misi tidak diaktifkan untuk akun ini.", 403);
    }
    const schema = body.type === "smart_purchase" ? smartPurchaseInput : businessStarterInput;
    const r = schema.safeParse(body.input);
    if (!r.success) {
      throw new ApiError("INVALID_INPUT", "Input misi tidak valid.", 422, {
        errors: r.error.issues.slice(0, 5).map((i) => ({ loc: i.path.map(String), msg: i.message })),
      });
    }
    // the report is written in the language the mission was started in
    const input: Record<string, unknown> = { ...(r.data as Record<string, unknown>), lang: curLang() };
    if (body.type === "smart_purchase") {
      const ids = (input.upload_ids as string[]) ?? [];
      if (ids.length > s.config.MAX_UPLOADS_PER_MISSION) throw new ApiError("INVALID_INPUT", "Terlalu banyak screenshot.", 422);
      for (const id of ids) {
        if (!(await s.repo.getUpload(u.id, id))) throw new ApiError("INVALID_INPUT", "Screenshot tidak ditemukan.", 422);
      }
    }
    const m = await s.repo.createMission(u.id, body.type, input);
    await s.audit("mission.create", req, u, null, { mission: m.id, type: body.type });
    return reply.code(201).send(missionView(m));
  });

  app.get("/api/v1/missions", async (req) => {
    const u = await currentUser(s, req);
    return { missions: (await s.repo.listMissions(u.id)).filter((m) => hasFeatureAccess(u.goal, m.type, !!u.onboardedAt)).map(missionView) };
  });

  app.get<{ Params: { mid: string } }>("/api/v1/missions/:mid", async (req) => missionView((await own(req, req.params.mid)).m));

  app.get<{ Params: { mid: string } }>("/api/v1/missions/:mid/events", async (req) => {
    const { m } = await own(req, req.params.mid);
    const { after } = parseBody(AfterQuery, req.query);
    return { events: await s.repo.listEvents(m.id, after) };
  });

  app.get<{ Params: { mid: string } }>("/api/v1/missions/:mid/evidence", async (req) => {
    const { m } = await own(req, req.params.mid);
    return { evidence: await s.repo.listEvidence(m.id) };
  });

  app.get<{ Params: { mid: string } }>("/api/v1/missions/:mid/report", async (req) => {
    const { m } = await own(req, req.params.mid);
    const r = await s.repo.getReport(m.id);
    if (!r || m.status !== S.COMPLETED) {
      throw new ApiError("NOT_FOUND", "Laporan belum tersedia.", 404, { status: m.status, validation: r?.validation ?? null });
    }
    return r;
  });

  app.post<{ Params: { mid: string } }>("/api/v1/missions/:mid/run", async (req, reply) => {
    const { u, m } = await own(req, req.params.mid);
    await launch(u, m);
    await s.audit("mission.run", req, u, null, { mission: m.id });
    return reply.code(202).send({ id: m.id, status: S.PLANNING });
  });

  app.post<{ Params: { mid: string } }>("/api/v1/missions/:mid/input", async (req, reply) => {
    const { u, m } = await own(req, req.params.mid);
    if (m.status !== S.WAITING_FOR_INPUT) throw new ApiError("INVALID_STATE_TRANSITION", "Misi tidak sedang menunggu input.", 409);
    const body = parseBody(InputBody, req.body);
    const filled = (k: string) => body[k] !== undefined && body[k] !== null && body[k] !== "";
    const inp: Record<string, unknown> = { ...m.input };
    if (m.type === "smart_purchase") {
      const man: Record<string, unknown> = { ...((inp.manual as Record<string, unknown>) ?? {}) };
      for (const k of ["product", "price", "seller", "store_rating", "review_count", "sold", "store_label"]) {
        if (filled(k)) man[k] = String(body[k]).slice(0, k === "product" || k === "seller" ? 200 : 80);
      }
      inp.manual = man;
    } else {
      if (filled("capital")) inp.capital = String(body.capital).slice(0, 30);
      const a: Record<string, unknown> = { ...((inp.assumptions as Record<string, unknown>) ?? {}) };
      for (const k of ["selling_price", "unit_cost", "fixed_costs"]) if (filled(k)) a[k] = String(body[k]).slice(0, 30);
      inp.assumptions = a;
    }
    requireProviders();
    await s.repo.updateInput(m.id, inp);
    await launch(u, (await s.repo.getMission(u.id, m.id))!);
    return reply.code(202).send({ id: m.id, status: S.PLANNING });
  });

  app.post<{ Params: { mid: string } }>("/api/v1/missions/:mid/retry", async (req, reply) => {
    const { u, m } = await own(req, req.params.mid);
    if (m.status !== S.FAILED) throw new ApiError("INVALID_STATE_TRANSITION", "Hanya misi yang gagal yang bisa dicoba lagi.", 409);
    requireProviders();
    if (!(await s.repo.resetForRetry(m.id))) throw new ApiError("INVALID_STATE_TRANSITION", "Status misi berubah; coba lagi.", 409);
    s.queue.kick();
    await s.audit("mission.retry", req, u, null, { mission: m.id });
    return reply.code(202).send({ id: m.id, status: S.PLANNING });
  });

  app.post<{ Params: { mid: string } }>("/api/v1/missions/:mid/cancel", async (req) => {
    const { u, m } = await own(req, req.params.mid);
    try {
      if (!isStatus(m.status)) throw new InvalidTransition(`${m.status} -> cancelled is not allowed`);
      transition(m.status, S.CANCELLED);
    } catch (e) {
      throw new ApiError("INVALID_STATE_TRANSITION", (e as Error).message, 409);
    }
    if (!(await s.repo.trySetStatus(m.id, [m.status], S.CANCELLED))) {
      throw new ApiError("INVALID_STATE_TRANSITION", "Status misi berubah; coba lagi.", 409);
    }
    await s.audit("mission.cancel", req, u, null, { mission: m.id });
    return missionView((await s.repo.getMission(u.id, m.id))!);
  });

  // ---- Human-in-the-loop: actions the agent proposes after a report; each one needs the user's approval ----
  app.get<{ Params: { mid: string } }>("/api/v1/missions/:mid/actions", async (req) => {
    const { m } = await own(req, req.params.mid);
    return { actions: actionState(await s.repo.listEvents(m.id, 0, 5000)) };
  });

  app.post<{ Params: { mid: string; aid: string } }>("/api/v1/missions/:mid/actions/:aid", async (req) => {
    const { u, m } = await own(req, req.params.mid);
    const { decision } = parseBody(actionDecision, req.body);
    const aid = req.params.aid;
    // one decision per action, even if the button is pressed twice (or two app processes get the clicks)
    const kind = await s.repo.withLock(`ventra_action_${m.id}`, async () => {
      const a = actionState(await s.repo.listEvents(m.id, 0, 5000)).find((x) => x.id === aid);
      if (!a) throw new ApiError("NOT_FOUND", "Usulan tindakan tidak ditemukan.", 404);
      if (a.status === "approved" || a.status === "rejected") throw new ApiError("ALREADY_DECIDED", "Usulan ini sudah diputuskan.", 409);
      let status: "approved" | "rejected" | "failed" = "rejected";
      let result: unknown = null;
      if (decision === "approve") {
        status = "approved";
        if (a.kind === "email_summary") {
          const r = await s.repo.getReport(m.id);
          if (!r || u.isGuest || !u.email) throw new ApiError("NOT_AVAILABLE", "Ringkasan tidak bisa dikirim untuk akun ini.", 400);
          const link = missionLink(s, m.id);
          const rep = r.report as { simple?: { product?: { name?: string } } };
          const name = String(rep.simple?.product?.name || "produk Anda").slice(0, 80);
          try {
            await mailOrLog(s, u, "action_email", tx(`Ringkasan Ventra: ${name}`, `Ventra summary: ${name}`), emailText(r.report, link), [tx("Buka laporan lengkap", "Open the full report"), link]);
            result = { sent_to: u.email };
          } catch (e) {
            if (!(e instanceof MailError)) throw e;
            status = "failed";
            result = { error: "Email belum terkirim. Coba lagi beberapa saat lagi." };
          }
        } else {
          result = { url: a.url ?? null, message: a.preview ?? null };
        }
      }
      await s.repo.addEvent(m.id, "action_decided", { id: aid, kind: a.kind, status, result, at: new Date().toISOString() });
      return { kind: a.kind, status };
    });
    await s.audit(`mission.action_${kind.status}`, req, u, u, { mission: m.id, kind: kind.kind });
    return { action: actionState(await s.repo.listEvents(m.id, 0, 5000)).find((x) => x.id === aid) };
  });
}
