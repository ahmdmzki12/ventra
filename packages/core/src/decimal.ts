import Decimal from "decimal.js";

/** Money and other exact numbers. Never use JS floats for rupiah amounts. */
export { Decimal };
export type Num = Decimal | number | string;

export const D = (x: Num): Decimal => (x instanceof Decimal ? x : new Decimal(x));

/** statistics.median for Decimals: middle value, or the mean of the two middle values. */
export function medianDec(values: Num[]): Decimal {
  if (!values.length) throw new Error("median of empty list");
  const s = values.map(D).sort((a, b) => a.comparedTo(b));
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : s[mid - 1]!.plus(s[mid]!).div(2);
}
