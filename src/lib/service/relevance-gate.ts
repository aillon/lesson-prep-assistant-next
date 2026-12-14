/**
 * The relevance gate, layer one of two: decides whether search found enough to call the model.
 * Explained in CONCEPTS.md, section 8. Decisions: D8, D35, D40, D41, D42, D43.
 */

import type { Filters } from "@/lib/domain/types";
import type { SearchResult } from "@/lib/ports/retriever";

export interface GateThresholds {
  minTerms: number;
  scoreFloor: number;
  minTermShare: number;
}

/**
 * Decides whether the search results justify a model call. It leans toward passing (D41):
 * the model's INSUFFICIENT marker is the second check.
 */
export function passesRelevanceGate(
  { queryTerms, passages }: SearchResult,
  filters: Filters,
  lessonExists: boolean,
  thresholds: GateThresholds,
): boolean {
  const best = passages[0];
  if (!best) {
    return false;
  }
  // A question that names a lesson is judged on whether the lesson exists, not on score (D42).
  if (filters.lesson !== undefined) {
    return lessonExists;
  }
  return (
    best.matchedTerms.length >= thresholds.minTerms &&
    best.score >= thresholds.scoreFloor &&
    best.matchedTerms.length / queryTerms.length >= thresholds.minTermShare
  );
}
