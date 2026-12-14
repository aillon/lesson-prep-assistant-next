/**
 * Query parsing: "Lesson N" becomes a filter, "activity N.M" sets the lesson but stays in the
 * text, and "warm-up" or "first activity" becomes activity N.1.
 * Explained in CONCEPTS.md, section 3. Decisions: D39, D55, D56.
 */

import type { Filters } from "@/lib/domain/types";

const LESSON = /\blesson\s+(\d+)\b/gi;
const ACTIVITY = /\bactivity\s+(\d+)\.\d+\b/gi;
// The first activity of a lesson is always the warm-up, numbered N.1 (D39).
const FIRST_ACTIVITY = /\b(?:warm[\s-]?ups?|first\s+activity)\b/gi;

export interface ParsedQuery {
  searchText: string;
  filters: Filters;
}

/**
 * "lesson N" becomes a lesson filter and leaves the search text. "activity N.M" also sets
 * lesson N but stays in the text, so that activity's section scores higher.
 * Two different lessons in one question set no filter.
 */
export function parseQuery(question: string): ParsedQuery {
  const mentions = [...question.matchAll(LESSON), ...question.matchAll(ACTIVITY)];
  const lessons = new Set(mentions.map((match) => Number(match[1])));
  if (lessons.size !== 1) {
    return { searchText: question, filters: {} };
  }

  const [lesson] = lessons;
  const searchText = question
    .replace(LESSON, " ")
    .replace(FIRST_ACTIVITY, `activity ${lesson}.1`)
    .replace(/\s+/g, " ")
    .trim();
  return { searchText, filters: { lesson } };
}
