import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Bm25Retriever } from "@/lib/adapters/bm25-retriever";
import { MemoryCache } from "@/lib/adapters/memory-cache";
import { MockLlm } from "@/lib/adapters/mock-llm";
import { LlmRefusalError, LlmUnavailableError } from "@/lib/domain/errors";
import { loadChunks } from "@/lib/domain/load-chunks";
import type { Cache } from "@/lib/ports/cache";
import type { LLMClient } from "@/lib/ports/llm-client";
import { CircuitBreaker } from "@/lib/service/circuit-breaker";
import { QaService } from "@/lib/service/qa-service";

const retriever = new Bm25Retriever(loadChunks());

function setUp(llm: LLMClient = new MockLlm(), cache: Cache = new MemoryCache(60)) {
  const generate = vi.spyOn(llm, "generate");
  const breaker = new CircuitBreaker();
  const log = vi.fn();
  const service = new QaService({
    retriever,
    llm,
    cache,
    thresholds: { minTerms: 1, scoreFloor: 0.5, minTermShare: 0.5 },
    contentVersion: "test",
    loadedScope: "Grade 6, Unit 2",
    breaker,
    timeoutMs: 10_000,
    log,
  });
  return { service, generate, breaker, log };
}

/** A model that always gives this reply. */
function replying(reply: string): LLMClient {
  return { model: "fake", generate: async () => reply };
}

describe("QaService", () => {
  it("answers with the passages it sent as sources", async () => {
    const { service } = setUp();
    const result = await service.ask("What are the learning targets for Lesson 5?");

    expect(result.status).toBe("answered");
    expect(result.answer).toContain("[1]");
    expect(result.sources.every((source) => source.lesson === 5)).toBe(true);
    expect(result.attribution).toContain("openupresources.org");
  });

  it("returns not_found with the closest passages, without calling the model", async () => {
    const { service, generate } = setUp();
    const result = await service.ask("Where do I find the field trip permission form?");

    expect(result.status).toBe("not_found");
    expect(result.sources.length).toBeGreaterThan(0);
    expect(generate).not.toHaveBeenCalled();
  });

  it("names the loaded unit when nothing matches", async () => {
    const { service, generate } = setUp();
    const result = await service.ask("What are the learning targets for Lesson 25?");

    expect(result).toMatchObject({ status: "not_found", sources: [] });
    expect(result.answer).toContain("Grade 6, Unit 2");
    expect(generate).not.toHaveBeenCalled();
  });

  it("turns the model's INSUFFICIENT marker into not_found", async () => {
    const { service } = setUp(replying("INSUFFICIENT\n"));
    const result = await service.ask("How do I teach dividing fractions?");

    expect(result.status).toBe("not_found");
    expect(result.answer).not.toContain("INSUFFICIENT");
  });

  it("serves a repeated question from the cache", async () => {
    const { service, generate } = setUp();
    const first = await service.ask("What is the summary of Lesson 7?");
    const second = await service.ask("  what is the SUMMARY of  lesson 7? ");

    expect(second.answer).toBe(first.answer);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("keeps separate cache entries for different lesson filters", async () => {
    const { service, generate } = setUp();
    await service.ask("What is the summary?", { lesson: 2 });
    await service.ask("What is the summary?", { lesson: 3 });

    expect(generate).toHaveBeenCalledTimes(2);
  });
});

describe("QaService failures", () => {
  const QUESTION = "What is the summary of Lesson 7?";
  const DEGRADED = "The summary isn't available right now. Here are the most relevant passages.";

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Asks, then runs the clock past the retry delay. */
  async function askThroughRetry(service: QaService) {
    const result = service.ask(QUESTION);
    await vi.advanceTimersByTimeAsync(1_000);
    return result;
  }

  it("gives up after 10 seconds without a retry, and does not cache that", async () => {
    // AbortSignal.timeout ignores fake timers, so stand in one that uses setTimeout.
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    });
    const { service, generate, log } = setUp(new MockLlm("slow"));

    const pending = service.ask(QUESTION);
    await vi.advanceTimersByTimeAsync(10_000);
    const result = await pending;

    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(result).toMatchObject({ status: "degraded", answer: DEGRADED });
    expect(result.sources.length).toBeGreaterThan(0);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0].degradedReason).toBe("llm_timeout");

    const again = service.ask(QUESTION);
    await vi.advanceTimersByTimeAsync(10_000);
    await again;
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("retries once when the model is unavailable, then degrades", async () => {
    const { service, generate } = setUp(new MockLlm("down"));
    const result = await askThroughRetry(service);

    expect(result).toMatchObject({ status: "degraded", answer: DEGRADED });
    expect(result.sources.length).toBeGreaterThan(0);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("does not retry a failure that would happen again", async () => {
    const llm: LLMClient = {
      model: "fake",
      generate: async () => {
        throw new LlmUnavailableError("Bad API key.", false);
      },
    };
    const { service, generate } = setUp(llm);

    expect((await service.ask(QUESTION)).status).toBe("degraded");
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("logs a refusal as its own reason and does not count it as a failure", async () => {
    const llm: LLMClient = {
      model: "fake",
      generate: async () => {
        throw new LlmRefusalError("The model refused.");
      },
    };
    const { service, breaker, log } = setUp(llm);
    await service.ask(QUESTION);

    expect(log.mock.calls[0][0].degradedReason).toBe("llm_refusal");
    expect(breaker.failureCount).toBe(0);
  });

  it("stops calling the model after 5 failed questions, for 30 seconds", async () => {
    const { service, generate } = setUp(new MockLlm("down"));
    for (let i = 0; i < 5; i++) {
      await askThroughRetry(service);
    }
    generate.mockClear();

    expect((await service.ask(QUESTION)).status).toBe("degraded");
    expect(generate).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(30_000);
    await askThroughRetry(service);
    expect(generate).toHaveBeenCalled();
  });

  it("does not count a skipped call as a failure", async () => {
    const { service, generate, breaker } = setUp();
    for (let i = 0; i < 5; i++) {
      breaker.recordFailure();
    }

    await service.ask(QUESTION);

    expect(generate).not.toHaveBeenCalled();
    expect(breaker.failureCount).toBe(5);
  });

  it("degrades when no citation matches a passage that was sent", async () => {
    const { service } = setUp(new MockLlm("garbage"));
    const result = await service.ask(QUESTION);

    expect(result).toMatchObject({ status: "degraded", answer: DEGRADED });
  });

  it("logs why a garbage reply was degraded", async () => {
    const { service, log } = setUp(new MockLlm("garbage"));
    await service.ask(QUESTION);

    expect(log.mock.calls[0][0].degradedReason).toBe("invalid_citations");
  });

  it("drops only the invalid citations", async () => {
    const { service } = setUp(replying("Ratios compare amounts [1] [9]."));
    const result = await service.ask(QUESTION);

    expect(result).toMatchObject({ status: "answered", answer: "Ratios compare amounts [1]." });
  });

  it("answers without the cache when the cache is down", async () => {
    const fail = async () => {
      throw new Error("cache down");
    };
    const { service, log } = setUp(new MockLlm(), { get: fail, set: fail });

    expect((await service.ask(QUESTION)).status).toBe("answered");
    expect(log.mock.calls[0][0].cacheError).toContain("cache down");
  });

  it("logs one entry per question, without the question", async () => {
    const { service, log } = setUp();
    const result = await service.ask(QUESTION);

    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toMatchObject({
      requestId: expect.any(String),
      status: "answered",
      timings: { cache: 0, search: 0, llm: 0, total: 0 },
      topScore: result.sources[0].score,
      cacheHit: false,
      model: "mock",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("summary of Lesson");
  });
});
