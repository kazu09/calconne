export class SlidingWindowRateLimiter {
  private readonly store = new Map<string, number[]>();

  constructor(
    private readonly windowMs: number,
    private readonly limit: number
  ) {}

  private nextSweep = 0;

  consume(key: string): boolean {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    if (now >= this.nextSweep) {
      for (const [id, hits] of this.store)
        if (hits[hits.length - 1] <= cutoff) this.store.delete(id);
      this.nextSweep = now + this.windowMs;
    }
    if (this.store.size >= 50000 && !this.store.has(key)) return false;
    const recent = (this.store.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= this.limit) {
      this.store.set(key, recent);
      return false;
    }
    recent.push(now);
    this.store.set(key, recent);
    return true;
  }
}
