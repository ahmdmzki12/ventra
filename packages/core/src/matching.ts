/** Deterministic product matching. Images or similar names never establish identity. */
export const IDENTICAL = "identical", EQUIVALENT = "equivalent", POSSIBLE = "possible", REJECTED = "rejected";
export type MatchClass = typeof IDENTICAL | typeof EQUIVALENT | typeof POSSIBLE | typeof REJECTED;
export type Category = "phone" | "laptop" | "generic";
export type ProductAttrs = Partial<Record<"brand" | "model" | "storage" | "ram" | "condition" | "type", string | null | undefined>>;

export const REQUIRED_ATTRS: Record<Category, readonly (keyof ProductAttrs)[]> = { // extend per category
  phone: ["brand", "model", "storage", "condition"],
  laptop: ["brand", "model", "ram", "storage", "condition"],
  generic: ["brand", "model", "condition"],
};
const EQUIVALENT_ALLOWED_DIFFS: Record<Category, ReadonlySet<string>> = { // attributes that may differ for an *equivalent* product
  phone: new Set(["brand", "model", "storage"]),
  laptop: new Set(["brand", "model", "ram", "storage"]),
  generic: new Set(["brand", "model"]),
};

export interface MatchResult {
  matchClass: MatchClass;
  matched: string[];
  differing: string[];
  unknown: string[];
}

const norm = (v: unknown): string | null => (v === null || v === undefined || v === "" || v === "unknown" ? null : String(v).trim().toLowerCase());

const TYPE_STOP = new Set(["dan", "untuk", "the", "and", "for", "with", "dengan", "baru", "new", "original", "ori", "murah", "pria", "wanita", "anak"]);

/** Kind of item ('sandal', 'sandal gunung', 'HP', 'laptop') as a set of words; synonyms are the extractor's job. */
function typeWords(v: unknown): Set<string> {
  return new Set((String(v ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length >= 2 && !TYPE_STOP.has(w)));
}

export const isCategory = (c: unknown): c is Category => c === "phone" || c === "laptop" || c === "generic";

/** Identical: every required attribute known and equal. Equivalent: same kind of item, at least one attribute in common,
 *  and only attributes that may differ for this category differ. A different kind of item (a sandal vs a motorbike) is rejected. */
export function matchProduct(reference: ProductAttrs, candidate: ProductAttrs, category: string = "generic"): MatchResult {
  const cat: Category = isCategory(category) ? category : "generic";
  const required = REQUIRED_ATTRS[cat], allowed = EQUIVALENT_ALLOWED_DIFFS[cat];
  const res: MatchResult = { matchClass: POSSIBLE, matched: [], differing: [], unknown: [] };
  const rt = typeWords(reference.type), ct = typeWords(candidate.type);
  if (rt.size && ct.size && ![...rt].some((w) => ct.has(w))) return { ...res, matchClass: REJECTED, differing: ["type"] };
  for (const a of required) {
    const r = norm(reference[a]), c = norm(candidate[a]);
    if (r === null || c === null) res.unknown.push(a);
    else if (r === c) res.matched.push(a);
    else res.differing.push(a);
  }
  if (res.differing.length) {
    const sameKind = rt.size > 0 && ct.size > 0;
    res.matchClass = res.differing.every((d) => allowed.has(d)) && (res.matched.length > 0 || sameKind) ? EQUIVALENT : REJECTED;
  } else {
    res.matchClass = res.unknown.length ? POSSIBLE : IDENTICAL;
  }
  return res;
}
