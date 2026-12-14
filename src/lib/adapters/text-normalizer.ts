/**
 * Text normalization: strips LaTeX and blanks, lowercases, drops stopwords and stems, for both
 * chunks and questions. Explained in CONCEPTS.md, section 6. Decisions: D44, D49.
 */

import { stemmer } from "stemmer";

// Small and written by hand. "lesson" is here because nearly every question says it,
// and the lesson number is handled by the query parser as a filter.
const STOPWORDS = new Set(
  `a about an and are as at be by do does for from how i in is it its of on or s
   should that the their there these this to was we what when where which who with
   you your lesson lessons`.split(/\s+/),
);

const BLANK_PLACEHOLDER = /\\boxed\{\\phantom\{[^}]*\}\}/g;
const LATEX_COMMAND = /\\[a-zA-Z]+/g;
const UNDERSCORE_RUN = /_{2,}/g;
const TOKEN = /[a-z0-9]+(?:\.[0-9]+)?/g; // keeps "3.2" as one token

/**
 * Turns text into search terms: no LaTeX or blanks, lowercase, no stopwords, stemmed
 * ("cookies" and "cookie" become the same term). Used for both chunks and questions.
 */
export function normalize(text: string): string[] {
  const cleaned = text
    .replace(BLANK_PLACEHOLDER, " ")
    .replace(LATEX_COMMAND, " ")
    .replace(UNDERSCORE_RUN, " ")
    .toLowerCase();
  const words = cleaned.match(TOKEN) ?? [];
  return words.filter((word) => !STOPWORDS.has(word)).map((word) => stemmer(word));
}
