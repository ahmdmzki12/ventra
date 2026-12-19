import { Parser } from "htmlparser2";

const SKIP = new Set(["script", "style", "noscript", "svg", "head"]);

export interface ParsedHtml {
  title: string;
  text: string;
  meta: Record<string, string>;
  ld: string[];
}

/** Visible text, <title>, product-related meta tags and JSON-LD blocks of a page. */
export function parseHtml(html: string): ParsedHtml {
  const out: string[] = [];
  const meta: Record<string, string> = {};
  const ld: string[] = [];
  let skip = 0;
  let inLd = false;
  let inTitle = false;
  let title = "";
  let ldBuf = "";
  const p = new Parser(
    {
      onopentag(tag, a) {
        if (tag === "meta") {
          const k = (a.property || a.name || a.itemprop || "").toLowerCase();
          const ok = k.startsWith("og:") || k.startsWith("product:") || ["description", "twitter:title", "twitter:description"].includes(k);
          if (k && a.content && ok && !(k in meta)) meta[k] = a.content.trim().slice(0, 400);
        }
        if (tag === "title") inTitle = true;
        if (tag === "script" && (a.type || "").toLowerCase().includes("ld+json")) {
          inLd = true;
          ldBuf = "";
        }
        if (SKIP.has(tag)) skip++;
      },
      ontext(data) {
        if (inTitle) title += data;
        if (inLd) ldBuf += data;
        else if (!skip && data.trim()) out.push(data.trim());
      },
      onclosetag(tag) {
        if (tag === "title") inTitle = false;
        if (tag === "script" && inLd) {
          inLd = false;
          ld.push(ldBuf);
        }
        if (SKIP.has(tag) && skip) skip--;
      },
    },
    { decodeEntities: true, lowerCaseTags: true },
  );
  p.write(html);
  p.end();
  return { title: title.replace(/\s+/g, " ").trim(), text: out.join(" ").replace(/\s+/g, " ").trim(), meta, ld };
}

export const htmlToText = (html: string) => parseHtml(html).text;

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => !!x && typeof x === "object" && !Array.isArray(x);

function walkLd(node: unknown, out: Json[]): void {
  if (Array.isArray(node)) return node.forEach((x) => walkLd(x, out));
  if (!isObj(node)) return;
  const t = node["@type"];
  const types = (Array.isArray(t) ? t : [t]).map((x) => String(x).toLowerCase());
  if (types.includes("product")) out.push(node);
  for (const k of ["@graph", "itemListElement", "mainEntity"]) if (k in node) walkLd(node[k], out);
}

/** Public schema.org Product / AggregateRating / Offer data and OpenGraph tags, as plain strings. */
export function structuredData(meta: Record<string, string>, ldBlocks: string[]): Record<string, string> {
  const prods: Json[] = [];
  for (const raw of ldBlocks) {
    try {
      walkLd(JSON.parse(raw), prods);
    } catch {
      /* broken JSON-LD: ignore */
    }
  }
  const out: Record<string, unknown> = {};
  const p = prods[0];
  if (p) {
    const agg = isObj(p.aggregateRating) ? p.aggregateRating : {};
    let offer: unknown = p.offers ?? {};
    if (Array.isArray(offer)) offer = offer[0] ?? {};
    const o = isObj(offer) ? offer : {};
    const seller = o.seller;
    const brand = p.brand;
    Object.assign(out, {
      name: p.name,
      brand: isObj(brand) ? brand.name : brand,
      price: o.price ?? o.lowPrice,
      currency: o.priceCurrency,
      availability: String(o.availability ?? "").split("/").at(-1) || null,
      seller: isObj(seller) ? seller.name : null,
      rating: agg.ratingValue,
      rating_count: agg.ratingCount ?? agg.reviewCount,
    });
  }
  if (meta["og:title"] && !out.name) out.name = meta["og:title"];
  if (meta["product:price:amount"] && !out.price) {
    out.price = meta["product:price:amount"];
    out.currency = meta["product:price:currency"];
  }
  if (meta["og:description"] || meta.description) out.description = meta["og:description"] || meta.description;
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(out)) {
    if (v === null || v === undefined || v === "" || (typeof v === "object" && !Object.keys(v as object).length)) continue;
    clean[k] = String(v).trim().slice(0, 300);
  }
  return clean;
}

const STRUCT_LABEL: Record<string, string> = {
  name: "Nama produk",
  brand: "Merek",
  price: "Harga",
  currency: "Mata uang",
  availability: "Ketersediaan",
  seller: "Penjual",
  rating: "Rating",
  rating_count: "Jumlah rating",
  description: "Deskripsi",
};

/** Structured data rendered as text so the model can read it AND textPresent() can check it. */
export function structuredText(sd: Record<string, string>): string {
  const keys = Object.keys(sd);
  if (!keys.length) return "";
  const parts = keys.map((k) => {
    let v = sd[k]!;
    if (k === "price" && (sd.currency === "IDR" || sd.currency === "Rp")) v = `Rp ${v}`;
    return `${STRUCT_LABEL[k] ?? k}: ${v}`;
  });
  return `Data terstruktur halaman: ${parts.join("; ")}.`;
}

/** Reader/search output is markdown with images, links and tracking URLs: keep only the readable words. */
export function cleanMarkdown(t: string): string {
  return (t || "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\b(?:Buka media \d+ di modal|tokopedia-logo|Image \d+:)\s*/gi, " ")
    .replace(/(^|\s)-?(?:undefined|NaN|Infinity)(?=\s|$|[\]/.,])/g, "$1 ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\S*%[0-9A-F]{2}\S*/g, " ")
    .replace(/[#*_`>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
