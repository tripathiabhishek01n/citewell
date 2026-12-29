// Copyright (c) 2026 Abhishek Tripathi. MIT License.
/** Token bucket per client: `burst` requests at once, refilled evenly over a minute. */
export class RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();
  private readonly burst: number;
  private readonly now: () => number;

  constructor(perMinute: number, now: () => number = Date.now) {
    this.burst = perMinute;
    this.now = now;
  }

  /** Returns 0 when allowed, otherwise how many seconds to wait. */
  take(client: string): number {
    const at = this.now();
    const perMs = this.burst / 60_000;
    if (this.buckets.size > 10_000) this.forgetIdle(at);
    const bucket = this.buckets.get(client) ?? { tokens: this.burst, at };
    const tokens = Math.min(this.burst, bucket.tokens + (at - bucket.at) * perMs);
    const allowed = tokens >= 1;
    this.buckets.set(client, { tokens: allowed ? tokens - 1 : tokens, at });
    return allowed ? 0 : Math.ceil((1 - tokens) / perMs / 1000);
  }

  private forgetIdle(at: number): void {
    for (const [client, bucket] of this.buckets) if (at - bucket.at > 60_000) this.buckets.delete(client);
  }
}
