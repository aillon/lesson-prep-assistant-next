/**
 * Circuit breaker: 5 failures in 60 seconds skip the model for 30 seconds.
 * Explained in CONCEPTS.md, section 11. Decisions: D13, D57, D58.
 */

const MAX_FAILURES = 5;
const WINDOW_MS = 60_000;
const OPEN_MS = 30_000;

/**
 * Skips the model after repeated failures (D13). Old failures are not cleared on reopening,
 * so one more failure while they are still in the window opens it again.
 */
export class CircuitBreaker {
  private failureTimes: number[] = [];
  private openUntil = 0;

  /** Failures in the window, as of the last one recorded. */
  get failureCount(): number {
    return this.failureTimes.length;
  }

  isOpen(): boolean {
    return Date.now() < this.openUntil;
  }

  recordFailure(): void {
    const now = Date.now();
    this.failureTimes = [...this.failureTimes.filter((time) => now - time < WINDOW_MS), now];
    if (this.failureTimes.length >= MAX_FAILURES) {
      this.openUntil = now + OPEN_MS;
    }
  }
}
