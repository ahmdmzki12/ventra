/** Public contact details shown on the site (footer, landing page, pricing, privacy). */
export const CONTACT = {
  email: "mrafifariq@gmail.com",
  phone: "0858-9404-5387",
  wa: "6285894045387",
};

/** WhatsApp chat link with a prefilled message. */
export const waLink = (text = "Halo Ventra, saya ingin bertanya.") => `https://wa.me/${CONTACT.wa}?text=${encodeURIComponent(text)}`;
export const mailLink = (subject = "Pertanyaan tentang Ventra") => `mailto:${CONTACT.email}?subject=${encodeURIComponent(subject)}`;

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
