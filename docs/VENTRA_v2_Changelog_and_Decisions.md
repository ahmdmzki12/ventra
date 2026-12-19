# VENTRA v2.0 — Audit, Changelog, and Decisions
**Date:** 11 December 2026 · **Scope:** update of `VENTRA_Technical_Blueprint_for_Claude.md` (v1.0 → v2.0)

## 0. Documents audited
| Document | Status |
|---|---|
| `VENTRA_Technical_Blueprint_for_Claude.md` v1.0 (8 Dec 2026) | Audited in full; updated to v2.0 |
| `VENTRA_Master_Blueprint_NEXORA.pdf` | **Not available in this session.** Not updated. Upload it and the same changes will be applied to it, preserving its existing content. |
| Pinterest visual references | Not available as files here; the design direction is recorded in §9 of the blueprint and must be matched against them by the designer. |

## 1. Audit — what stays valid (kept unchanged)
Mission state machine and retry policy; prompt-injection principles; Mission Control, MarketPulse, StockMind (all formulas, round-up break-even, scenarios), Decision Engine, Report Validator responsibilities; provider-neutral LLM adapter; cost controls; Free/Pro hypotheses (5 missions; Rp99,000, 50 missions); ownership/RLS and guest-token design; API style and error object; observability events; 10-day plan structure; backend-enforced quotas; "no fake integrations" rules.

## 2. Audit — conflicts and gaps found in v1.0
| # | Finding | Resolution in v2.0 |
|---|---|---|
| 1 | Smart Purchase described as product comparison; no anti-scam purpose | Repositioned as Scam Prevention & Purchase Intelligence (§1.2, §6) |
| 2 | No input path for screenshots/links of ads | Added upload + URL + manual inputs, Listing Intelligence (§5.2, §6.1–6.2) |
| 3 | Risk labels `low/moderate/elevated_observed_risk` differ from the four new statuses | Replaced by `lower_risk / caution / high_risk / insufficient_information`; mapping: low→lower, moderate→caution, elevated→high |
| 4 | Risk status could be produced by an LLM | Now computed by deterministic gating from cited indicators (§6.4) |
| 5 | No identical-vs-equivalent product distinction | Deterministic product matching (§6.5) |
| 6 | "Do not rank by cheapest price" lacked a method | Eligibility gates + weighted score + labels (§6.6) |
| 7 | Screen list had 14 entries (Pricing, Usage separate); owner agreed on 12 | Back to 12 screens; Pricing and Usage folded into Settings/Dashboard (§9.5) |
| 8 | UI direction "Liquid Glass" with a violet-led palette | Replaced by Elegant Intelligence; Auto/System theme; full Light Mode (§9) |
| 9 | StockMind scope implied for both features | Primarily Business Starter; Smart Purchase uses only the shared total-cost function |
| 10 | No SSRF/upload/image-privacy controls | Added §8.3, §13 |
| 11 | Source access (Facebook, marketplaces) unaddressed | Source-access matrix; nothing assumed available (§8.2) |
| 12 | Tagline "Before you buy, let VENTRA verify" conflicts with the rule "never promise a seller is safe" | Kept as supplied, but requires an adjacent disclaimer and forbids "verified/safe" in results (§1.2, §9.4). **Decision for the owner:** consider "check" instead of "verify" for legal safety. |

## 3. Changelog (v1.0 → v2.0)
**Added:** Listing Intelligence engine; screenshot/URL/manual inputs; evidence schema v2 (reliability tiers, hashes, upload refs); indicator catalog; risk gating rules; product-matching rules; offer-ranking algorithm; 16-section Smart Purchase Report; source-access matrix; SSRF and upload safeguards; image-privacy and retention rules; new tables (uploads, listings, seller_entities, risk_indicators, risk_assessments, product_candidates, product_matches, offer_comparisons); new endpoints (`/uploads`, `/missions/{id}/input`, `/listing`, `/risk`, `/offers`, `/evidence`, `/account/data`); new env vars; adversarial tests and an evaluation set; vision budget.  
**Changed:** product positioning; screen list (14→12); UI/UX direction and theming; risk enum; Smart Purchase workflow; Validator checks (match consistency, justified risk, no guarantee/accusation language); team responsibilities; 10-day plan; demo scenarios; cost-measurement note for Pro pricing.  
**Removed:** the v1 Smart Purchase laptop-comparison demo as the lead scenario (the laptop comparison may remain as a secondary example); separate Pricing/Usage screens.

## 4. Key architecture decisions
1. LLM extracts and explains; **code decides** risk status, match class, eligibility, and ranking.
2. Seller claims and screenshot text are untrusted, unverified data.
3. No scraping of social platforms or marketplaces; screenshots and public pages only; official APIs only if actually obtained.
4. Risk-adjusted ranking uses hard gates first, then configurable weights; weights and thresholds are defaults to be calibrated on a team-built evaluation set.
5. Evidence tiers and independent-source counts, not star ratings, drive credibility.
6. Vision-capable model required; use vision for OCR in P0 (no separate OCR service).
7. Auto/System theme, Dark primary, Light fully designed.

## 5. MVP scope
**In P0:** everything in blueprint §2.1–2.3. **Cut first if late (in order):** equivalent-product search; seller investigation depth beyond 2 independent sources; manual-entry polish; second marketplace source.  
**Deferred (P1):** PDF export, Pro gating, advanced TrustGraph and graph visualization, Approval Center, history filters, usage dashboard, image-only identification, antivirus scanning, seller watchlist.  
**Roadmap (P2):** payments, team plans, API access, reverse-image search, price tracker, alerts, browser extension.

## 6. Risks and limitations
- **Scope vs. time:** Smart Purchase P0 is large for 3 people and 10 working days; the cut line in §2.4 is the mitigation.
- **Data access:** alternative-product coverage depends on the search provider's index of public pages; marketplace API access is unverified. Phase 0 must test this before committing to the demo.
- **Accuracy:** fraud indicators are probabilistic; thresholds are uncalibrated until the evaluation set exists. Do not advertise accuracy figures.
- **Legal/ToS:** platform terms, personal data in screenshots (Indonesian PDP law), and defamation exposure need review before public launch. This is not legal advice.
- **Cost:** vision plus extra searches raise cost per mission; Pro pricing is unvalidated.
- **Vision reliability:** OCR can misread prices or models; critical fields trigger a user confirmation step.
- **Evidence staleness:** prices and seller status change; every item carries a retrieval timestamp and the report states when it was last checked.

## 7. Validation performed on the documents
Cross-checked: both features only; engines not exposed as products; Smart Purchase anti-scam purpose consistent in §1.2, §6, §9.4, §15; TrustGraph produces indicators with evidence and the status is gated by code; MarketPulse owns alternative search; Decision Engine uses §6.6; StockMind deterministic; every capability tied to an access path in §8.2. Not executed: no code or tests exist yet, so nothing in these documents has been run.
