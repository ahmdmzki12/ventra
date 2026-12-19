import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { isProduction } from "../../config/env.js";
import { hashPassword, hashToken, verifyPassword } from "../../lib/crypto.js";
import { EMAIL, EmailRejected, validateEmail } from "../../lib/email-check.js";
import { ApiError } from "../../lib/errors.js";
import { parseBody, squash } from "../../lib/http.js";
import { MailError } from "../../lib/mailer.js";
import type { Services } from "../../services.js";
import { sendReset, sendVerification } from "./emails.js";
import { OAuthError } from "./oauth.js";
import {
  authResponse,
  COOKIE,
  currentToken,

  ensureAdminRole,
  newSession,
  OAUTH_COOKIE,
  OAUTH_INTENT_COOKIE,
  OAUTH_PATH,
  sessionUser,
  setSessionCookie,
  userView,
} from "./session.js";

const RESEND_COOLDOWN_S = 60;

const Credentials = z.object({ email: z.string().max(1000), password: z.string().max(1000), name: z.string().max(1000).nullish() });
const TokenBody = z.object({ token: z.string().max(500) });
const ForgotBody = z.object({ email: z.string().max(1000) });
const ResetBody = z.object({ token: z.string().max(500), password: z.string().max(1000) });

const passwordOk = (pw: string) => pw.length >= 8 && pw.length <= 200;
const secondsSince = (d: Date | null) => (d ? (Date.now() - d.getTime()) / 1000 : Infinity);

export async function authRoutes(app: FastifyInstance, { services: s }: { services: Services }): Promise<void> {
  const blockCheck = async (req: FastifyRequest) => {
    if (await s.repo.ipBlocked(req.ip)) {
      throw new ApiError("IP_BLOCKED", "Akses dari jaringan ini diblokir. Hubungi admin Ventra jika ini keliru.", 403);
    }
  };

  // ---------------- register / verify ----------------
  app.post("/api/v1/auth/register", async (req, reply) => {
    await blockCheck(req);
    const rkey = `register|${req.ip}`;
    if (s.registerLimiter.blocked(rkey)) {
      throw new ApiError("RATE_LIMITED", "Terlalu banyak pendaftaran dari jaringan ini. Coba lagi dalam 1 jam.", 429);
    }
    s.registerLimiter.fail(rkey);
    const c = parseBody(Credentials, req.body);
    let email: string;
    try {
      email = await validateEmail(c.email, s.config.EMAIL_DNS_CHECK);
    } catch (e) {
      if (e instanceof EmailRejected) throw new ApiError(e.code, e.message, 422);
      throw e;
    }
    if (!passwordOk(c.password)) throw new ApiError("INVALID_INPUT", "Kata sandi minimal 8 karakter.", 422);
    if (await s.repo.getUserByEmail(email)) throw new ApiError("EMAIL_TAKEN", "Email sudah terdaftar.", 409);
    const name = squash(c.name).slice(0, 80) || null;
    const uid = await s.repo.createUser({ email, pwHash: await hashPassword(c.password), name, verified: false, ip: req.ip });
    const u = (await s.repo.getUser(uid))!;
    let sent = true;
    try {
      await sendVerification(s, u);
    } catch (e) {
      if (e instanceof MailError && e.kind === "recipient") {
        // the mail server says this mailbox does not exist: do not keep the account
        await s.repo.deleteUser(uid);
        throw new ApiError("EMAIL_UNDELIVERABLE", "Alamat email ini tidak bisa menerima pesan. Periksa lagi alamatnya.", 422);
      }
      sent = false;
    }
    await ensureAdminRole(s, u);
    await s.audit("auth.register", req, u, null, { method: "email" });
    await s.repo.touchLogin(uid, req.ip);
    return authResponse(s, reply, uid, 201, { verification_sent: sent });
  });

  app.post("/api/v1/auth/verify", async (req) => {
    const t = parseBody(TokenBody, req.body).token.trim();
    const u = t ? await s.repo.getUserByVerifyHash(hashToken(t)) : undefined;
    if (!u) throw new ApiError("VERIFY_INVALID", "Link verifikasi tidak valid atau sudah dipakai.", 400);
    if (!u.verifyExpires || u.verifyExpires < new Date()) throw new ApiError("VERIFY_EXPIRED", "Link verifikasi sudah kedaluwarsa.", 410);
    await s.repo.markVerified(u.id);
    await s.audit("auth.verified", req, u);
    return { ok: true };
  });

  app.post("/api/v1/auth/verify/resend", async (req) => {
    const u = await sessionUser(s, req);
    if (u.emailVerified) return { ok: true, already_verified: true };
    const wait = Math.ceil(RESEND_COOLDOWN_S - secondsSince(u.verifySentAt));
    if (wait > 0) throw new ApiError("RATE_LIMITED", `Tunggu ${wait} detik sebelum mengirim ulang.`, 429, { retry_after: wait });
    try {
      await sendVerification(s, u);
    } catch (e) {
      if (e instanceof MailError) throw new ApiError("EMAIL_FAILED", "Email verifikasi gagal dikirim. Coba lagi sebentar lagi.", 502);
      throw e;
    }
    await s.audit("auth.verify_resent", req, u);
    return { ok: true, cooldown: RESEND_COOLDOWN_S };
  });

  // ---------------- login / guest / session ----------------
  app.post("/api/v1/auth/login", async (req, reply) => {
    await blockCheck(req);
    const c = parseBody(Credentials, req.body);
    const email = c.email.trim().toLowerCase();
    const key = `${email}|${req.ip}`;
    if (s.limiter.blocked(key)) {
      await s.audit("auth.login_blocked", req, { email: email.slice(0, 120) });
      throw new ApiError("RATE_LIMITED", "Terlalu banyak percobaan. Coba lagi nanti.", 429);
    }
    const u = await s.repo.getUserByEmail(email);
    if (!u || !u.pwHash || !(await verifyPassword(c.password, u.pwHash))) {
      s.limiter.fail(key);
      await s.audit("auth.login_failed", req, { id: u?.id ?? null, email: email.slice(0, 120) }, null, {
        reason: u ? "wrong_password" : "unknown_email",
      });
      throw new ApiError("INVALID_CREDENTIALS", "Email atau kata sandi salah.", 401);
    }
    s.limiter.clear(key);
    await ensureAdminRole(s, u);
    await s.audit("auth.login", req, u, null, { method: "email" });
    await s.repo.touchLogin(u.id, req.ip);
    return authResponse(s, reply, u.id);
  });

  app.post("/api/v1/auth/guest", async (req, reply) => {
    await blockCheck(req);
    const ip = req.ip;
    if (ip && s.config.GUEST_PER_IP_DAYS > 0 && (await s.repo.guestCountByIp(ip, s.config.GUEST_PER_IP_DAYS)) >= 1) {
      await s.audit("auth.guest_refused", req, null, null, { reason: "ip_limit" });
      throw new ApiError(
        "GUEST_LIMIT",
        "Akun tamu dari jaringan ini sudah pernah dibuat. Daftar gratis untuk melanjutkan — hanya butuh 1 menit.",
        429,
      );
    }
    const uid = await s.repo.createUser({
      email: `guest-${randomUUID().replace(/-/g, "").slice(0, 12)}@guest.invalid`,
      pwHash: null,
      isGuest: true,
      ip,
    });
    await s.audit("auth.guest", req, (await s.repo.getUser(uid))!);
    return authResponse(s, reply, uid, 201);
  });

  /** Like /me, but "not signed in" is a normal answer (no red 401 in the browser console). */
  app.get("/api/v1/auth/session", async (req) => {
    try {
      return { user: userView(await sessionUser(s, req)) };
    } catch (e) {
      if (e instanceof ApiError) return { user: null };
      throw e;
    }
  });

  app.get("/api/v1/auth/me", async (req) => ({ user: userView(await sessionUser(s, req)) }));

  app.post("/api/v1/auth/logout", async (req, reply) => {
    const u = await sessionUser(s, req);
    const tok = currentToken(req);
    if (tok) await s.repo.deleteSession(hashToken(tok));
    await s.audit("auth.logout", req, u);
    reply.clearCookie(COOKIE, { path: "/" });
    return { ok: true };
  });

  // ---------------- forgot / reset password ----------------
  /** Always the same answer, whether or not the address has an account (no account discovery). */
  app.post("/api/v1/auth/forgot", async (req) => {
    await blockCheck(req);
    const email = parseBody(ForgotBody, req.body).email.trim().toLowerCase().slice(0, 254);
    const key = `forgot|${req.ip}`;
    if (s.limiter.blocked(key)) throw new ApiError("RATE_LIMITED", "Terlalu banyak permintaan. Coba lagi nanti.", 429);
    s.limiter.fail(key);
    const u = EMAIL.test(email) ? await s.repo.getUserByEmail(email) : undefined;
    if (u && !u.isGuest) {
      if (secondsSince(u.resetSentAt) >= RESEND_COOLDOWN_S) {
        try {
          await sendReset(s, u);
          await s.audit("auth.reset_requested", req, u);
        } catch (e) {
          if (!(e instanceof MailError)) throw e;
        }
      }
    } else {
      await s.audit("auth.reset_requested", req, { email: email.slice(0, 120) }, null, { reason: "unknown_email" });
    }
    return { ok: true };
  });

  const resetUser = async (token: string) => {
    const t = token.trim();
    const u = t ? await s.repo.getUserByResetHash(hashToken(t)) : undefined;
    if (!u) throw new ApiError("RESET_INVALID", "Link atur ulang tidak valid atau sudah dipakai.", 400);
    if (!u.resetExpires || u.resetExpires < new Date()) throw new ApiError("RESET_EXPIRED", "Link atur ulang sudah kedaluwarsa.", 410);
    return u;
  };

  app.get<{ Params: { token: string } }>("/api/v1/auth/reset/:token", async (req) => {
    const u = await resetUser(req.params.token);
    const at = u.email.indexOf("@");
    return { ok: true, email: at > 1 ? `${u.email[0]}•••${u.email.slice(at - 1)}` : u.email };
  });

  app.post("/api/v1/auth/reset", async (req) => {
    const b = parseBody(ResetBody, req.body);
    const u = await resetUser(b.token);
    if (!passwordOk(b.password)) throw new ApiError("INVALID_INPUT", "Kata sandi minimal 8 karakter.", 422);
    await s.repo.setPassword(u.id, await hashPassword(b.password));
    await s.audit("auth.password_reset", req, u);
    return { ok: true };
  });

  // ---------------- Sign in with Google / Apple ----------------
  app.get("/api/v1/auth/providers", async () => ({
    google: s.oauth.configured("google"),
    apple: s.oauth.configured("apple"),
    dev: s.config.NODE_ENV !== "production",
    mail_dev: s.mailer.dev,
  }));

  const oauthFail = (reply: FastifyReply, code: string) => {
    reply.clearCookie(OAUTH_COOKIE, { path: OAUTH_PATH });
    reply.clearCookie(OAUTH_INTENT_COOKIE, { path: OAUTH_PATH });
    return reply.redirect(`/oauth-error/${encodeURIComponent(code)}`, 303);
  };

  app.get<{ Params: { provider: string }; Querystring: { intent?: string } }>("/api/v1/auth/oauth/:provider/start", async (req, reply) => {
    const { provider } = req.params;
    // "Masuk dengan Google" signs in existing accounts only; "Daftar dengan Google" may create one. Default: sign in.
    const intent = req.query.intent === "register" ? "register" : "login";
    // The provider returns to PUBLIC_BASE_URL. If the page was opened on another local alias (127.0.0.1 vs localhost),
    // the state cookie would be set for the wrong host: move to the configured address first. Only between local
    // aliases: behind a proxy the Host seen here can differ from the public address, and redirecting would loop.
    const pub = new URL(s.config.PUBLIC_BASE_URL);
    const local = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
    if (s.oauth.configured(provider) && local.has(pub.hostname) && local.has(req.hostname) && req.host !== pub.host) {
      return reply.redirect(`${s.config.PUBLIC_BASE_URL.replace(/\/+$/, "")}/api/v1/auth/oauth/${provider}/start?intent=${intent}`, 302);
    }
    let started: { url: string; state: string };
    try {
      started = s.oauth.start(provider);
    } catch (e) {
      if (e instanceof OAuthError) return oauthFail(reply, e.code);
      throw e;
    }
    // Apple posts the callback cross-site (form_post), so its state cookie must be SameSite=None (needs HTTPS).
    const apple = provider === "apple";
    const cookieOpts = {
      httpOnly: true,
      sameSite: apple ? ("none" as const) : ("lax" as const),
      secure: apple || isProduction(s.config),
      maxAge: 600,
      path: OAUTH_PATH,
    };
    reply.setCookie(OAUTH_COOKIE, started.state, cookieOpts);
    reply.setCookie(OAUTH_INTENT_COOKIE, intent, cookieOpts);
    return reply.redirect(started.url, 302);
  });

  const oauthComplete = async (req: FastifyRequest, reply: FastifyReply, provider: string, code: string, state: string) => {
    let email: string;
    let oname: string | null;
    try {
      ({ email, name: oname } = await s.oauth.finish(provider, code, state, req.cookies[OAUTH_COOKIE] ?? ""));
    } catch (e) {
      if (e instanceof OAuthError) return oauthFail(reply, e.code);
      throw e;
    }
    if (!EMAIL.test(email)) return oauthFail(reply, "email_unverified");
    const existing = await s.repo.getUserByEmail(email);
    // Signing in never creates an account: a new address is sent to the sign-up page instead.
    if (!existing && req.cookies[OAUTH_INTENT_COOKIE] !== "register") return oauthFail(reply, "not_registered");
    if (!existing) {
      // same safeguards as signing up with email
      if (await s.repo.ipBlocked(req.ip)) return oauthFail(reply, "blocked");
      const rkey = `register|${req.ip}`;
      if (s.registerLimiter.blocked(rkey)) return oauthFail(reply, "rate_limited");
      s.registerLimiter.fail(rkey);
    }
    const uid = existing ? existing.id : await s.repo.createUser({ email, pwHash: null, name: oname, ip: req.ip });
    if (existing && !existing.name && oname) await s.repo.setName(uid, oname);
    if (existing && !existing.emailVerified) await s.repo.markVerified(uid); // the provider has verified this address
    const u = (await s.repo.getUser(uid))!;
    await ensureAdminRole(s, u);
    await s.audit(existing ? "auth.login" : "auth.register", req, u, null, { method: provider });
    await s.repo.touchLogin(uid, req.ip);
    reply.clearCookie(OAUTH_COOKIE, { path: OAUTH_PATH });
    reply.clearCookie(OAUTH_INTENT_COOKIE, { path: OAUTH_PATH });
    setSessionCookie(s, reply, await newSession(s, uid));
    return reply.redirect(u.onboardedAt ? "/dashboard" : "/onboarding", 303);
  };

  app.get<{ Params: { provider: string }; Querystring: { code?: string; state?: string; error?: string } }>(
    "/api/v1/auth/oauth/:provider/callback",
    async (req, reply) => {
      if (req.query.error) return oauthFail(reply, "cancelled");
      return oauthComplete(req, reply, req.params.provider, req.query.code ?? "", req.query.state ?? "");
    },
  );

  // Apple answers with a form POST
  app.post<{ Params: { provider: string } }>("/api/v1/auth/oauth/:provider/callback", async (req, reply) => {
    const f = (req.body ?? {}) as Record<string, string>;
    if (f.error) return oauthFail(reply, "cancelled");
    return oauthComplete(req, reply, req.params.provider, f.code ?? "", f.state ?? "");
  });
}
