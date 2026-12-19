import { createHash, randomBytes } from "node:crypto";
import type { Config } from "../../config/env.js";
import { safeEqual } from "../../lib/crypto.js";

// Sign in with Google / Apple (OAuth 2.0 authorization-code flow, server side).
// The ID token comes straight from the provider's token endpoint over TLS (server to server), so its claims are
// trusted without a local signature check (OpenID Connect Core 3.1.3.7). Issuer, audience, expiry, nonce and
// "email verified" are still checked.
// Apple needs a client secret that is a JWT signed with your Apple key: generate it yourself (valid up to 6 months)
// and put it in APPLE_CLIENT_SECRET.

export type Provider = "google" | "apple";

const PROVIDERS: Record<Provider, { authUrl: string; tokenUrl: string; issuers: string[]; scope: string }> = {
  google: {
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    issuers: ["https://accounts.google.com", "accounts.google.com"],
    scope: "openid email profile",
  },
  apple: {
    authUrl: "https://appleid.apple.com/auth/authorize",
    tokenUrl: "https://appleid.apple.com/auth/token",
    issuers: ["https://appleid.apple.com"],
    scope: "name email",
  },
};
const STATE_TTL_MS = 600_000;

export class OAuthError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export type TokenPost = (url: string, data: Record<string, string>) => Promise<Record<string, unknown>>;

export const defaultPost: TokenPost = async (url, data) => {
  const r = await fetch(url, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(data),
    signal: AbortSignal.timeout(10_000),
  });
  if (r.status !== 200) throw new OAuthError("exchange_failed");
  return (await r.json()) as Record<string, unknown>;
};

const b64url = (b: Buffer) => b.toString("base64url");

export function decodeJwtPayload(token: string): Record<string, unknown> {
  try {
    const part = token.split(".")[1] ?? "";
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new OAuthError("invalid_token");
  }
}

export const isProvider = (p: string): p is Provider => p === "google" || p === "apple";

/** Pending sign-in attempts live in memory (one Node process). A restart in the middle only makes that attempt fail. */
export class OAuthFlows {
  private pending = new Map<string, { provider: Provider; nonce: string; verifier: string; t: number }>();

  constructor(
    private readonly c: Config,
    private readonly post: TokenPost = defaultPost,
    private readonly now: () => number = Date.now,
  ) {}

  private creds(p: string): [string, string] {
    if (p === "google") return [this.c.GOOGLE_CLIENT_ID, this.c.GOOGLE_CLIENT_SECRET];
    if (p === "apple") return [this.c.APPLE_CLIENT_ID, this.c.APPLE_CLIENT_SECRET];
    return ["", ""];
  }

  configured(p: string): boolean {
    const [id, secret] = this.creds(p);
    return isProvider(p) && !!id && !!secret;
  }

  redirectUri(p: Provider): string {
    return `${this.c.PUBLIC_BASE_URL.replace(/\/+$/, "")}/api/v1/auth/oauth/${p}/callback`;
  }

  /** Returns the provider's authorization URL and the state, which must also go into a cookie. */
  start(p: string): { url: string; state: string } {
    if (!isProvider(p) || !this.configured(p)) throw new OAuthError("not_configured");
    const t = this.now();
    for (const [k, v] of this.pending) if (t - v.t > STATE_TTL_MS) this.pending.delete(k);
    if (this.pending.size > 5000) throw new OAuthError("busy");
    const state = b64url(randomBytes(24));
    const nonce = b64url(randomBytes(24));
    const verifier = b64url(randomBytes(48));
    this.pending.set(state, { provider: p, nonce, verifier, t });
    const [cid] = this.creds(p);
    const q = new URLSearchParams({
      client_id: cid,
      redirect_uri: this.redirectUri(p),
      response_type: "code",
      scope: PROVIDERS[p].scope,
      state,
      nonce,
    });
    if (p === "google") {
      q.set("code_challenge", b64url(createHash("sha256").update(verifier).digest()));
      q.set("code_challenge_method", "S256");
      q.set("prompt", "select_account");
    } else {
      q.set("response_mode", "form_post"); // Apple requires form_post when asking for name/email
    }
    return { url: `${PROVIDERS[p].authUrl}?${q.toString()}`, state };
  }

  /** Validates the callback; returns the verified email and the display name the provider shares. */
  async finish(p: string, code: string, state: string, cookieState: string): Promise<{ email: string; name: string | null }> {
    if (!state || !cookieState || !safeEqual(state, cookieState)) throw new OAuthError("state_mismatch");
    const pend = this.pending.get(state);
    this.pending.delete(state);
    if (!pend || pend.provider !== p || this.now() - pend.t > STATE_TTL_MS) throw new OAuthError("state_mismatch");
    if (!code) throw new OAuthError("cancelled");
    const [cid, secret] = this.creds(p);
    const data: Record<string, string> = {
      grant_type: "authorization_code",
      code,
      redirect_uri: this.redirectUri(pend.provider),
      client_id: cid,
      client_secret: secret,
    };
    if (p === "google") data.code_verifier = pend.verifier;
    let tok: Record<string, unknown>;
    try {
      tok = await this.post(PROVIDERS[pend.provider].tokenUrl, data);
    } catch (e) {
      if (e instanceof OAuthError) throw e;
      throw new OAuthError("exchange_failed");
    }
    const c = decodeJwtPayload(String(tok.id_token ?? ""));
    if (!PROVIDERS[pend.provider].issuers.includes(String(c.iss))) throw new OAuthError("invalid_token");
    const aud = c.aud;
    if (!(aud === cid || (Array.isArray(aud) && aud.includes(cid)))) throw new OAuthError("invalid_token");
    if (typeof c.exp !== "number" || c.exp < this.now() / 1000) throw new OAuthError("invalid_token");
    if (c.nonce !== pend.nonce) throw new OAuthError("invalid_token");
    const email = String(c.email ?? "").trim().toLowerCase();
    if (!email || !(c.email_verified === true || c.email_verified === "true")) throw new OAuthError("email_unverified");
    const name = String(c.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || null;
    return { email, name };
  }
}
