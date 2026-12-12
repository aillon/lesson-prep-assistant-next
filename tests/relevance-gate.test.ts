import { describe, expect, it } from "vitest";
import type { Passage } from "@/lib/domain/types";
import { passesRelevanceGate } from "@/lib/service/relevance-gate";

const thresholds = { minTerms: 1, scoreFloor: 0.5, minTermShare: 0.5 };

/** One passage with the given score, matching `matched` of `total` query terms. */
function result(score: number, matched: number, total: number) {
  const queryTerms = Array.from({ length: total }, (_, i) => `term${i}`);
  const passage = { score, matchedTerms: queryTerms.slice(0, matched) } as Passage;
  return { queryTerms, passages: [passage] };
}

describe("passesRelevanceGate", () => {
  it("passes a lesson that exists, whatever the score", () => {
    expect(passesRelevanceGate(result(0.01, 1, 8), { lesson: 5 }, true, thresholds)).toBe(true);
  });

  it("rejects a lesson that does not exist", () => {
    expect(passesRelevanceGate(result(5, 2, 2), { lesson: 25 }, false, thresholds)).toBe(false);
  });

  it("requires score and term share when no lesson is named", () => {
    expect(passesRelevanceGate(result(3, 2, 4), {}, true, thresholds)).toBe(true);
    expect(passesRelevanceGate(result(3, 1, 4), {}, true, thresholds)).toBe(false);
    expect(passesRelevanceGate(result(0.4, 2, 2), {}, true, thresholds)).toBe(false);
  });
});
