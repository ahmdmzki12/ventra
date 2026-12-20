/** Deterministic core for VENTRA. No network, no LLM: every function here is pure and unit-tested.
 *  Ported from legacy/backend/src/ventra_core (+ the pure text parsers of pipeline_core.py). */
export * from "./decimal.js";
export * as calc from "./calc.js";
export * from "./risk.js";
export * from "./matching.js";
export * from "./reviews.js";
export * from "./ranking.js";
export * from "./compare.js";
export * from "./text.js";
export { setLangSource, type CoreLang } from "./i18n.js";
