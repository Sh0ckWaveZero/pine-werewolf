type Entry = { startedAt: number; count: number };
type Options = { limit?: number; windowMs?: number; maxTrackedIPs?: number };

/** A bounded, in-memory room-creation quota keyed by the resolved client IP. */
export class CreationQuota {
  private readonly entries = new Map<string, Entry>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxTrackedIPs: number;

  constructor(options: Options = {}) {
    this.limit = options.limit ?? 5;
    this.windowMs = options.windowMs ?? 60_000;
    this.maxTrackedIPs = options.maxTrackedIPs ?? 4096;
  }

  consume(ip: string, now = Date.now()): boolean {
    const existing = this.entries.get(ip);
    if (existing && now - existing.startedAt < this.windowMs) {
      this.entries.delete(ip);
      this.entries.set(ip, existing);
      if (existing.count >= this.limit) return false;
      existing.count++;
      return true;
    }

    if (existing) this.entries.delete(ip);
    if (this.entries.size >= this.maxTrackedIPs) {
      for (const [key, entry] of this.entries) {
        if (now - entry.startedAt >= this.windowMs) this.entries.delete(key);
      }
      while (this.entries.size >= this.maxTrackedIPs) {
        const oldest = this.entries.keys().next().value;
        if (oldest === undefined) break;
        this.entries.delete(oldest);
      }
    }
    this.entries.set(ip, { startedAt: now, count: 1 });
    return true;
  }

  get trackedIPCount(): number {
    return this.entries.size;
  }
}
