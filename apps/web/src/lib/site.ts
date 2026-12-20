/** Public contact details shown on the site (footer, landing page, pricing, privacy). */
export const CONTACT = {
  email: "offcialventra@gmail.com",
};

export const mailLink = (subject = "Pertanyaan tentang Ventra", body = "") =>
  `mailto:${CONTACT.email}?subject=${encodeURIComponent(subject)}` + (body ? `&body=${encodeURIComponent(body)}` : "");

/** Link pasted in the landing page hero, picked up by the Smart Purchase form after sign-in. */
export const PENDING_LINK = "ventra_pending_link";

/** Cloudflare Web Analytics, only when the server has a token (CF_ANALYTICS_TOKEN). Cookieless; tracks SPA navigation. */
export async function loadAnalytics(): Promise<void> {
  try {
    const r = await fetch("/api/v1/site");
    if (!r.ok) return;
    const { cf_analytics_token: token } = (await r.json()) as { cf_analytics_token: string | null };
    if (!token || document.querySelector("script[data-cf-beacon]")) return;
    const s = document.createElement("script");
    s.defer = true;
    s.src = "https://static.cloudflareinsights.com/beacon.min.js";
    s.setAttribute("data-cf-beacon", JSON.stringify({ token, spa: true }));
    document.head.appendChild(s);
  } catch {
    /* analytics is optional */
  }
}
