/**
 * In-memory failure counter (one Node process on Hostinger, so memory is shared by every request).
 * A restart forgets the counts, which only makes the limit more lenient for a moment.
 */
export class Limiter {
  private fails = new Map<string, number[]>();

  constructor(
    readonly maxFail = 5,
    readonly windowMs = 15 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  private recent(key: string): number[] {
    const t = this.now();
    const list = (this.fails.get(key) ?? []).filter((x) => t - x < this.windowMs);
    if (list.length) this.fails.set(key, list);
    else this.fails.delete(key);
    return list;
  }

  blocked(key: string): boolean {
    return this.recent(key).length >= this.maxFail;
  }

  fail(key: string): void {
    if (this.fails.size > 20_000) this.sweep();
    this.fails.set(key, [...this.recent(key), this.now()]);
  }

  clear(key: string): void {
    this.fails.delete(key);
  }

  private sweep(): void {
    for (const k of [...this.fails.keys()]) this.recent(k);
  }
}
