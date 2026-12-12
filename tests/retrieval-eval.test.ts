import { describe, expect, it } from "vitest";
import { Bm25Retriever } from "@/lib/adapters/bm25-retriever";
import { loadConfig } from "@/lib/config";
import { loadChunks } from "@/lib/domain/load-chunks";
import { parseQuery } from "@/lib/service/query-parser";
import { passesRelevanceGate } from "@/lib/service/relevance-gate";
import evalFile from "./eval-questions.json";

// These are not_found but pass the gate on purpose; the model has to reject them (D36, D42).
const LEFT_TO_THE_MODEL = [
  "What are the answers to the practice problems in Lesson 4?",
  "How do I teach dividing fractions?",
];

const retriever = new Bm25Retriever(loadChunks());
const config = loadConfig({});
const thresholds = {
  minTerms: config.RELEVANCE_MIN_TERMS,
  scoreFloor: config.RELEVANCE_SCORE_FLOOR,
  minTermShare: config.RELEVANCE_MIN_TERM_SHARE,
};

describe("search and gate on the eval questions", () => {
  it.each(evalFile.questions)("$question", async (entry) => {
    const { searchText, filters } = parseQuery(entry.question);
    const result = await retriever.search(searchText, filters);
    const answerable = entry.expectedStatus === "answered";

    if (answerable) {
      const lessons = result.passages.map((passage) => passage.lesson);
      expect(lessons.some((lesson) => entry.expectedLessons.includes(lesson))).toBe(true);
    }
    const passes = passesRelevanceGate(result, filters, retriever.hasChunks(filters), thresholds);
    expect(passes).toBe(answerable || LEFT_TO_THE_MODEL.includes(entry.question));
  });
});
