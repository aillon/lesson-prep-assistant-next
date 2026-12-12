import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryCache } from "@/lib/adapters/memory-cache";
import type { AskResult } from "@/lib/domain/types";

const result: AskResult = {
  status: "answered",
  answer: "a",
  sources: [],
  attribution: "",
  latencyMs: 0,
};

describe("MemoryCache", () => {
  afterEach(() => vi.useRealTimers());

  it("forgets an entry after the TTL", async () => {
    vi.useFakeTimers();
    const cache = new MemoryCache(60);
    await cache.set("key", result);

    vi.advanceTimersByTime(59_000);
    expect(await cache.get("key")).toEqual(result);
    vi.advanceTimersByTime(1_000);
    expect(await cache.get("key")).toBeUndefined();
  });
});
