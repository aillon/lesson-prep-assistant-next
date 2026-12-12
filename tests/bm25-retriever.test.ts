import { describe, expect, it } from "vitest";
import { Bm25Retriever } from "@/lib/adapters/bm25-retriever";
import type { Chunk } from "@/lib/domain/types";

function chunk(id: string, lesson: number, text: string): Chunk {
  const base = { grade: 6, unit: 2, lessonTitle: "Title", section: "Section", url: "https://x.test" };
  return { ...base, id, lesson, text };
}

const retriever = new Bm25Retriever([
  chunk("a", 1, "A ratio compares two quantities."),
  chunk("b", 2, "Equivalent ratios come from multiplying."),
  chunk("c", 3, "A recipe for green paint."),
]);

describe("Bm25Retriever", () => {
  it("ranks an exact match first and returns only chunks that match a term", async () => {
    const { passages, queryTerms } = await retriever.search("equivalent ratios", {});

    expect(passages.map((passage) => passage.id)).toEqual(["b", "a"]);
    expect(passages[0].matchedTerms).toEqual(queryTerms);
    expect(passages[0].score).toBeGreaterThan(passages[1].score);
  });

  it("applies the lesson filter", async () => {
    const { passages } = await retriever.search("ratios", { lesson: 1 });

    expect(passages.map((passage) => passage.id)).toEqual(["a"]);
  });

  it("returns a named lesson in page order when there is nothing to search for", async () => {
    const lesson5 = new Bm25Retriever([chunk("z", 5, "First."), chunk("y", 5, "Second.")]);

    const { passages } = await lesson5.search("What is about?", { lesson: 5 });

    expect(passages.map((passage) => [passage.id, passage.score])).toEqual([
      ["z", 0],
      ["y", 0],
    ]);
  });
});
