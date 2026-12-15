type Timer = ReturnType<typeof setTimeout>;

export class SlidingWindowLimit {
  private readonly attempts = new Map<string, number[]>();
  private expiryTimer: Timer | undefined;

  constructor(
    private readonly windowMs: number,
    private readonly maximum: number,
    private readonly maximumKeys = 10_000
  ) {}

  record(key: string, now = Date.now()) {
    this.prune(now);
    const recent = (this.attempts.get(key) ?? []).filter(
      (time) => now - time < this.windowMs
    );
    if (recent.length >= this.maximum) {
      const retryAfterMs = Math.max(1, this.windowMs - (now - recent[0]));
      this.scheduleExpiry(now);
      return { allowed: false as const, retryAfterMs };
    }
    if (!this.attempts.has(key) && this.attempts.size >= this.maximumKeys)
      this.evictOldestKey();
    this.attempts.set(key, [...recent, now]);
    this.scheduleExpiry(now);
    return { allowed: true as const, retryAfterMs: 0 };
  }

  prune(now = Date.now()) {
    for (const [key, values] of this.attempts) {
      const recent = values.filter((time) => now - time < this.windowMs);
      if (recent.length) this.attempts.set(key, recent);
      else this.attempts.delete(key);
    }
  }

  get size() {
    return this.attempts.size;
  }

  private evictOldestKey() {
    let candidate: string | undefined;
    let oldest = Number.POSITIVE_INFINITY;
    for (const [key, values] of this.attempts) {
      if ((values[0] ?? 0) < oldest) {
        oldest = values[0] ?? 0;
        candidate = key;
      }
    }
    if (candidate) this.attempts.delete(candidate);
  }

  private scheduleExpiry(now: number) {
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    let earliest = Number.POSITIVE_INFINITY;
    for (const values of this.attempts.values())
      earliest = Math.min(earliest, (values[0] ?? now) + this.windowMs);
    if (!Number.isFinite(earliest)) return;
    this.expiryTimer = setTimeout(
      () => {
        this.expiryTimer = undefined;
        this.prune();
        this.scheduleExpiry(Date.now());
      },
      Math.max(1, earliest - now)
    );
    this.expiryTimer.unref?.();
  }
}
