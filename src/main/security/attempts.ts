import { fixedSecurityError, SecurityError } from '../../shared/security';

const FREE_FAILURES = 4;
const FIRST_WAIT_MS = 30_000;
const MAX_WAIT_MS = 300_000;

export class AttemptLimiter {
  private failures = 0;
  private blockedUntil = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly now: () => number = Date.now) {}

  waitSeconds(): number {
    return Math.max(0, Math.ceil((this.blockedUntil - this.now()) / 1000));
  }

  run<T>(attempt: () => Promise<T>): Promise<T> {
    const result = this.queue.then(() => this.runOne(attempt));
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async runOne<T>(attempt: () => Promise<T>): Promise<T> {
    const waiting = this.waitSeconds();
    if (waiting > 0) throw fixedSecurityError('too-many-attempts', waiting);
    try {
      const value = await attempt();
      this.failures = 0;
      this.blockedUntil = 0;
      return value;
    } catch (error) {
      if (
        error instanceof SecurityError &&
        (error.code === 'wrong-password' || error.code === 'wrong-recovery-code')
      ) {
        this.registerFailure();
      }
      throw error;
    }
  }

  private registerFailure(): void {
    this.failures += 1;
    if (this.failures <= FREE_FAILURES) return;
    const wait = Math.min(FIRST_WAIT_MS * 2 ** (this.failures - FREE_FAILURES - 1), MAX_WAIT_MS);
    this.blockedUntil = this.now() + wait;
  }
}
