import type { FastifyReply, FastifyRequest } from "fastify";
import { isProduction } from "../../config/env.js";
import type { User } from "../../db/schema.js";
import { hashToken, newToken } from "../../lib/crypto.js";
import { ApiError } from "../../lib/errors.js";
import type { Services } from "../../services.js";

export const COOKIE = "ventra_session";
export const OAUTH_COOKIE = "ventra_oauth";
export const OAUTH_PATH = "/api/v1/auth/oauth";
/** "login" (existing accounts only) or "register" (may create the account), chosen by the button the user pressed. */
export const OAUTH_INTENT_COOKIE = "ventra_oauth_intent";

/** What the browser may know about the signed-in account. */
export function userView(u: User) {
  return {
    id: u.id,
    email: u.isGuest ? null : u.email,
    is_guest: u.isGuest,
    plan: u.plan,
    onboarded: !!u.onboardedAt,
    goal: u.goal,
    name: u.name,
    email_verified: u.emailVerified,
    is_admin: u.role === "admin",
    lang: u.lang === "en" || u.lang === "id" ? u.lang : null,
  };
}
export type UserView = ReturnType<typeof userView>;

/** The session token: "Authorization: Bearer" (scripts, tests) or the HttpOnly cookie (the browser). */
function tokenOf(req: FastifyRequest): { token: string | null; fromCookie: boolean } {
  const h = req.headers.authorization ?? "";
  if (h.toLowerCase().startsWith("bearer ")) return { token: h.slice(7).trim(), fromCookie: false };
  const c = req.cookies[COOKIE];
  return c ? { token: c, fromCookie: true } : { token: null, fromCookie: false };
}

/** Any signed-in account, verified or not (/me, logout, verification, profile, delete account). */
export async function sessionUser(s: Services, req: FastifyRequest): Promise<User> {
  const { token, fromCookie } = tokenOf(req);
  // CSRF: another site can make the browser send the cookie, but it cannot add this header.
  if (fromCookie && !["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers["x-ventra"] !== "1") {
    throw new ApiError("CSRF_BLOCKED", "Permintaan ditolak. Muat ulang halaman lalu coba lagi.", 403);
  }
  const u = token ? await s.repo.getUserByToken(hashToken(token)) : undefined;
  if (!u) throw new ApiError("UNAUTHENTICATED", "Silakan masuk terlebih dahulu.", 401);
  // ADMIN_EMAILS also applies to sessions opened before the address was listed (no new login or restart needed)
  if (u.role !== "admin" && !u.isGuest && s.config.ADMIN_EMAILS.includes(u.email.toLowerCase())) {
    await ensureAdminRole(s, { ...u, email: u.email.toLowerCase() });
    return { ...u, role: "admin" };
  }
  return u;
}

/** Signed-in account whose email is verified: required for everything else. */
export async function currentUser(s: Services, req: FastifyRequest): Promise<User> {
  const u = await sessionUser(s, req);
  if (!u.emailVerified) throw new ApiError("EMAIL_UNVERIFIED", "Verifikasi email Anda terlebih dahulu.", 403);
  return u;
}

/** Admins only (role from ADMIN_EMAILS or the CLI). */
export async function adminUser(s: Services, req: FastifyRequest): Promise<User> {
  const u = await currentUser(s, req);
  if (u.role !== "admin") throw new ApiError("FORBIDDEN", "Halaman ini khusus admin.", 403);
  return u;
}

export function currentToken(req: FastifyRequest): string | null {
  return tokenOf(req).token;
}

/**
 * A browser-session cookie (no Max-Age/Expires): closing the browser ends the sign-in. The server-side record still
 * expires after SESSION_DAYS, and the web app also ends it when every VENTRA tab was closed (app/session.tsx).
 */
export function setSessionCookie(s: Services, reply: FastifyReply, token: string): void {
  reply.setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction(s.config),
    path: "/",
  });
}

export async function newSession(s: Services, userId: string): Promise<string> {
  const tok = newToken();
  await s.repo.createSession(userId, hashToken(tok), s.config.SESSION_DAYS);
  return tok;
}

/** Signs the account in on this browser. The token travels only in the HttpOnly cookie, never in the body. */
export async function authResponse(s: Services, reply: FastifyReply, userId: string, status = 200, extra: Record<string, unknown> = {}) {
  setSessionCookie(s, reply, await newSession(s, userId));
  const u = await s.repo.getUser(userId);
  if (!u) throw new ApiError("NOT_FOUND", "Akun tidak ditemukan.", 404);
  return reply.status(status).send({ user: userView(u), ...extra });
}

/** ADMIN_EMAILS: a listed address becomes admin as soon as the account exists (it still needs a verified email to use it). */
export async function ensureAdminRole(s: Services, u: User): Promise<void> {
  if (!u.isGuest && u.role !== "admin" && s.config.ADMIN_EMAILS.includes(u.email)) {
    await s.repo.setRole(u.email, "admin");
    await s.audit("admin.role_granted", null, { email: "ADMIN_EMAILS" }, u);
  }
}
