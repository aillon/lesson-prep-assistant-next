import { describe, expect, it, vi } from "vitest";
import { Bm25Retriever } from "@/lib/adapters/bm25-retriever";
import { MemoryCache } from "@/lib/adapters/memory-cache";
import { MockLlm } from "@/lib/adapters/mock-llm";
import { loadChunks } from "@/lib/domain/load-chunks";
import type { LLMClient } from "@/lib/ports/llm-client";
import { QaService } from "@/lib/service/qa-service";

const retriever = new Bm25Retriever(loadChunks());

function setUp(llm: LLMClient = new MockLlm()) {
  const generate = vi.spyOn(llm, "generate");
  const service = new QaService({
    retriever,
    llm,
    cache: new MemoryCache(60),
    thresholds: { minTerms: 1, scoreFloor: 0.5, minTermShare: 0.5 },
    contentVersion: "test",
    loadedScope: "Grade 6, Unit 2",
  });
  return { service, generate };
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
    const { service } = setUp({ generate: async () => "INSUFFICIENT\n" });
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
