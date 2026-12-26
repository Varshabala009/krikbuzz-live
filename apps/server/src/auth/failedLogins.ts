/**
 * Counts FAILED logins per email (lowercased) in a fixed window. A successful login is never
 * counted, so a fan who logs in often is never blocked; someone guessing passwords is, after
 * `max` failures, until the window ends. In memory: this is a single-instance server.
 */
export class FailedLoginLimiter {
  private readonly windows = new Map<string, { failures: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Seconds until this email may try again, or 0 if it may try now. */
  retryAfterSeconds(email: string): number {
    const entry = this.current(email.toLowerCase());
    if (!entry || entry.failures < this.max) return 0;
    return Math.max(1, Math.ceil((entry.resetAt - this.now()) / 1000));
  }

  recordFailure(email: string): void {
    const key = email.toLowerCase();
    const entry = this.current(key);
    if (entry) entry.failures += 1;
    else this.windows.set(key, { failures: 1, resetAt: this.now() + this.windowMs });
    if (this.windows.size > 10_000) this.prune();
  }

  private current(key: string): { failures: number; resetAt: number } | undefined {
    const entry = this.windows.get(key);
    if (entry && entry.resetAt <= this.now()) {
      this.windows.delete(key);
      return undefined;
    }
    return entry;
  }

  // keeps memory bounded when many different emails are tried
  private prune(): void {
    const now = this.now();
    for (const [key, entry] of this.windows) if (entry.resetAt <= now) this.windows.delete(key);
  }
}
