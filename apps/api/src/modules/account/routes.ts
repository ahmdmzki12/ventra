import { tx } from "../../lib/i18n.js";
import { rm } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { missionsRemaining, PLAN_MONTHLY_MISSIONS, planLimit } from "@ventra/shared";
import { z } from "zod";
import { hashPassword, verifyPassword } from "../../lib/crypto.js";
import { ApiError } from "../../lib/errors.js";
import { parseBody, squash } from "../../lib/http.js";
import type { Services } from "../../services.js";
import { authResponse, COOKIE, currentUser, sessionUser, userView } from "../auth/session.js";

const Onboarding = z.object({ goal: z.enum(["business", "smart"]).nullish() });
const ProfileBody = z.object({ name: z.string().max(1000) });
const PasswordBody = z.object({ current: z.string().max(1000).default(""), new: z.string().max(1000) });
const AccountDelete = z.object({ confirm: z.string().max(1000).default("") });

async function removeFiles(paths: string[]) {
  await Promise.all(paths.map((p) => rm(p, { force: true })));
}

export async function accountRoutes(app: FastifyInstance, { services: s }: { services: Services }): Promise<void> {
  app.patch("/api/v1/account/onboarding/goal", async (req) => {
    const u = await currentUser(s, req);
    if (u.onboardedAt) throw new ApiError("FORBIDDEN", "Onboarding akun ini sudah selesai.", 403);
    const { goal } = parseBody(Onboarding, req.body);
    await s.repo.saveOnboardingGoal(u.id, goal ?? null);
    const updatedUser = await s.repo.getUser(u.id);
    if (!updatedUser || updatedUser.onboardedAt) throw new ApiError("FORBIDDEN", "Onboarding akun ini sudah selesai.", 403);
    return { user: userView(updatedUser) };
  });

  app.post("/api/v1/account/onboarding", async (req) => {
    const u = await currentUser(s, req);
    if (u.onboardedAt) throw new ApiError("FORBIDDEN", "Onboarding akun ini sudah selesai.", 403);
    const { goal } = parseBody(Onboarding, req.body);
    if (!(await s.repo.completeOnboarding(u.id, goal ?? null))) {
      throw new ApiError("FORBIDDEN", "Onboarding akun ini sudah selesai.", 403);
    }
    return { user: userView((await s.repo.getUser(u.id))!) };
  });

  app.get("/api/v1/subscription", async (req) => {
    const u = await currentUser(s, req);
    if (u.isGuest) {
      const used = await s.repo.countGuestMissions(u.id);
      const limit = s.config.GUEST_MISSIONS;
      return { plan: "tamu", limit, used, remaining: Math.max(0, limit - used), plans: PLAN_MONTHLY_MISSIONS, guest: true };
    }
    const used = await s.repo.countStartedThisMonth(u.id);
    return { plan: u.plan, limit: planLimit(u.plan), used, remaining: missionsRemaining(u.plan, used), plans: PLAN_MONTHLY_MISSIONS };
  });

  // interface language of the account (follows the user to other devices; reports and emails use it)
  app.put("/api/v1/account/lang", async (req) => {
    const u = await sessionUser(s, req);
    const v = (req.body as { lang?: unknown } | null)?.lang;
    if (v !== "id" && v !== "en") throw new ApiError("INVALID_INPUT", tx("Bahasa tidak dikenal.", "Unknown language."), 422);
    await s.repo.setLang(u.id, v);
    return { user: userView((await s.repo.getUser(u.id))!) };
  });

  app.patch("/api/v1/account/profile", async (req) => {
    const u = await sessionUser(s, req);
    const name = squash(parseBody(ProfileBody, req.body).name);
    if (name.length < 2 || name.length > 80 || /[<>\x00-\x1f]/.test(name)) {
      throw new ApiError("INVALID_INPUT", tx("Nama 2–80 karakter, tanpa simbol < atau >.", "Name must be 2–80 characters, without < or >."), 422);
    }
    await s.repo.setName(u.id, name);
    await s.audit("account.name_changed", req, u);
    return { user: userView((await s.repo.getUser(u.id))!) };
  });

  app.post("/api/v1/account/password", async (req, reply) => {
    const u = await currentUser(s, req);
    if (u.isGuest) throw new ApiError("FORBIDDEN", "Akun tamu tidak memakai kata sandi.", 403);
    const b = parseBody(PasswordBody, req.body);
    const key = `pwchange|${u.id}`;
    if (s.limiter.blocked(key)) throw new ApiError("RATE_LIMITED", "Terlalu banyak percobaan. Coba lagi dalam 15 menit.", 429);
    // An account made with Google has no password yet: it may set one without "current"
    if (u.pwHash && !(await verifyPassword(b.current, u.pwHash))) {
      s.limiter.fail(key);
      throw new ApiError("WRONG_PASSWORD", "Kata sandi saat ini salah.", 403);
    }
    if (b.new.length < 8 || b.new.length > 200) throw new ApiError("INVALID_INPUT", "Kata sandi baru minimal 8 karakter.", 422);
    await s.repo.setPassword(u.id, await hashPassword(b.new)); // signs out every other device...
    await s.audit("account.password_changed", req, u);
    return authResponse(s, reply, u.id, 200, { ok: true }); // ...and keeps this one signed in
  });

  app.delete("/api/v1/account", async (req, reply) => {
    const u = await sessionUser(s, req);
    if (u.role === "admin") {
      throw new ApiError("FORBIDDEN", "Akun admin tidak bisa dihapus dari sini. Cabut dulu peran admin (ADMIN_EMAILS atau CLI).", 403);
    }
    const { confirm } = parseBody(AccountDelete, req.body);
    if (!u.isGuest && confirm.trim().toLowerCase() !== u.email.toLowerCase()) {
      throw new ApiError("INVALID_INPUT", "Ketik email akun Anda untuk konfirmasi.", 422);
    }
    await s.audit("account.deleted", req, u);
    await removeFiles(await s.repo.deleteUser(u.id));
    reply.clearCookie(COOKIE, { path: "/" });
    return { ok: true };
  });

  app.delete("/api/v1/account/data", async (req) => {
    const u = await currentUser(s, req);
    await s.audit("account.data_deleted", req, u);
    await removeFiles(await s.repo.deleteUserData(u.id));
    return { ok: true };
  });
}
