import { afterEach, describe, expect, it, vi } from "vitest";
import { CircuitBreaker } from "@/lib/service/circuit-breaker";

describe("CircuitBreaker", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not count failures older than 60 seconds", () => {
    vi.useFakeTimers();
    const breaker = new CircuitBreaker();
    for (let i = 0; i < 4; i++) {
      breaker.recordFailure();
    }

    vi.advanceTimersByTime(60_000);
    breaker.recordFailure();

    expect(breaker.isOpen()).toBe(false);
    expect(breaker.failureCount).toBe(1);
  });
});
