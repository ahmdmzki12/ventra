# ADR-0002 — Implementation status and deviations from the blueprint (11 Dec 2026)

## Built and tested (90 automated tests + 16 UI checks, all with FAKE AI/search providers)
Auth (register/login/guest, scrypt, hashed session tokens, HttpOnly cookie + CSRF header, login rate limit), private image uploads
(magic-byte check, size limit, EXIF stripped by re-encoding, retention cleanup), mission state machine with atomic transitions,
quota enforced in the backend at mission start, event log, evidence store, Smart Purchase pipeline (listing extraction, alternatives,
seller investigation, deterministic risk/match/ranking), Business Starter pipeline (research, StockMind scenarios), report validator,
data deletion, security headers (CSP), responsive web UI with dark/light/system theme.

## Deviations from the blueprint (decisions to confirm)
1. Persistence is SQLite (`data/ventra.db`) so it runs with zero setup. `supabase/migrations/0001_init.sql` is kept for a later migration and is untested.
2. Frontend is plain HTML/CSS/JS served by FastAPI (no Node build) instead of Next.js.
3. LLM adapters: Gemini (primary) and Anthropic. Search adapters: Tavily and Brave.
4. Quota counts missions when they START (not when drafted); resuming after "waiting for input" does not consume another.
5. Orchestration is a straightforward sequential pipeline, not LangGraph.
6. Pro plan exists only as a switch (`set-plan`); there is no payment flow, and the UI says so.

## NOT verified (never run against the real services)
- Live calls to Gemini, Tavily, Brave: request/response shapes are unit-tested with mock transports only. Model names, response formats, rate limits, and prompt quality need a first real run and tuning.
- Real-world extraction quality (OCR of screenshots, price extraction, seller-identity resolution) and the risk thresholds are uncalibrated.
- Layout was checked in a simulated browser (no visual/pixel review, no mobile devices).

## Known limitations
- Background missions run inside the server process; restarting the server during a run leaves that mission stuck in a running state.
- Login rate limiting and SSRF DNS pinning are basic (single process; DNS-rebinding window documented in `providers.py`).
- No email verification, password reset, PDF export (browser print only), approval center, or antivirus scan.
- A stored report is as good as its sources: alternatives depend on what the search provider returns.

## Update 18 Dec 2026 — store-assessment standard (Smart Purchase)
Built and tested (189 automated tests): store/product rating, review count, sold, store label, join age and location are extracted
"as displayed" and accepted only when that text is on the fetched page (verified) or read from a screenshot (unverified); review-pattern
and store-level indicators computed in `ventra_core/reviews.py`; new rule in `risk.classify`: >=2 different low-severity warning signs cap
the status at CAUTION; reassuring signs count only when verified; marketplace checkout on the listing page documents buyer protection;
explicit evidence standard in the `trust` prompt; reputation sub-score in ranking from verified numbers; link-source detection with
platform-specific requests for more data; search/LLM outages degrade to limitations. Full standard: `docs/STANDAR-PENILAIAN-TOKO.md`.
Not done (out of the agreed scope): the 7-section report layout, cheaper/premium comparison groups, marketplace data provider, robots.txt, UI changes.
Thresholds and weights are NOT calibrated on real cases.

## Update 18 Dec 2026 (2) — sources, market price, plain-language report, speed
Built and tested (216 automated tests + 37 UI checks with fake providers; real-provider runs on one Tokopedia link and one Shopee screenshot):
- Product extraction returns item type, name, search query, broad (brand-less) query and the marketplace visible in a screenshot.
- Offers: rupiah-only prices, same item type, shop pages only (news/comparison/review/wiki/video and removed listings rejected),
  Indonesian shops first, market-median outlier gate; market price reference from a brand-less search (>=3 rupiah prices) and the
  `price_far_above_market` indicator (>2.5x median).
- Page reader (Tavily Extract, `PAGE_READER`) for JavaScript-only pages and to complete marketplace pages that only expose structured
  data; store label verified only next to the store name in the page body (not the meta description).
- Parallel searches, page reads and seller checks (thread-safe Ctx); real runs 34–42 s.
- `report.simple` + `report.comparison` (layout_version 2): verdict, facts table, positive/watch lists, cheaper/premium groups, market
  price box, safety checklist; old sections kept under "Detail teknis". Time estimate on the progress screen. Static background (lag fix).
Not done: Shopee pages cannot be read automatically (screenshot needed); thresholds not calibrated on real cases.


Update (E2E web test, 2026-12-18): Shopee links now complete without a form (search fallback + price-unknown mode). Fixed: search snippets cleaned of broken page text ('undefined'); caution from missing proof no longer drops an alternative store (`warning_signs`); brand anti-impersonation warnings are not scam reports; urgency language needs real pay-now cues (code-side filter); mobile home overflow; manual price with dots.
