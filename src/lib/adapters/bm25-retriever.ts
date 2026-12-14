/**
 * BM25 keyword ranking: rare words count more, repeats saturate, long chunks are penalized.
 * Explained in CONCEPTS.md, section 7. Decisions: D7, D46, D48, D54, D55.
 */

import type { Chunk, Filters, Passage } from "@/lib/domain/types";
import type { Retriever, SearchResult } from "@/lib/ports/retriever";
import { normalize } from "./text-normalizer";

const K1 = 1.5; // how quickly repeating a term stops adding score
const B = 0.75; // how much long chunks are penalized

interface IndexedChunk {
  chunk: Chunk;
  termCounts: Map<string, number>;
  length: number;
}

/** In-memory BM25 keyword search (D7, D48). */
export class Bm25Retriever implements Retriever {
  private readonly documents: IndexedChunk[];
  private readonly documentFrequency = new Map<string, number>();
  private readonly averageLength: number;

  constructor(chunks: Chunk[]) {
    this.documents = chunks.map(indexChunk);
    for (const { termCounts } of this.documents) {
      for (const term of termCounts.keys()) {
        this.documentFrequency.set(term, (this.documentFrequency.get(term) ?? 0) + 1);
      }
    }
    const totalLength = this.documents.reduce((sum, document) => sum + document.length, 0);
    this.averageLength = totalLength / this.documents.length;
  }

  async search(text: string, filters: Filters, limit = 5): Promise<SearchResult> {
    const queryTerms = [...new Set(normalize(text))];
    // Term weights come from the whole corpus, so a filter never changes a score.
    const inScope = this.documents.filter((document) => matches(document.chunk, filters));

    // A named lesson and nothing to search for ("What is Lesson 5 about?"): page order (D54).
    if (queryTerms.length === 0 && filters.lesson !== undefined) {
      const passages = inScope
        .slice(0, limit)
        .map(({ chunk }) => ({ ...chunk, score: 0, matchedTerms: [] }));
      return { queryTerms, passages };
    }

    const passages = inScope
      .map((document) => this.score(document, queryTerms))
      .filter((passage) => passage.matchedTerms.length > 0)
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      .slice(0, limit);
    return { queryTerms, passages };
  }

  hasChunks(filters: Filters): boolean {
    return this.documents.some((document) => matches(document.chunk, filters));
  }

  private score({ chunk, termCounts, length }: IndexedChunk, queryTerms: string[]): Passage {
    const matchedTerms = queryTerms.filter((term) => termCounts.has(term));
    const lengthPenalty = K1 * (1 - B + (B * length) / this.averageLength);
    let score = 0;
    for (const term of matchedTerms) {
      const count = termCounts.get(term)!;
      score += (this.idf(term) * count * (K1 + 1)) / (count + lengthPenalty);
    }
    return { ...chunk, score, matchedTerms };
  }

  /** Rare terms weigh more. This form is never negative (D48). */
  private idf(term: string): number {
    const containing = this.documentFrequency.get(term) ?? 0;
    return Math.log(1 + (this.documents.length - containing + 0.5) / (containing + 0.5));
  }
}

function indexChunk(chunk: Chunk): IndexedChunk {
  const terms = normalize(`${chunk.lessonTitle} ${chunk.section} ${chunk.text}`);
  const termCounts = new Map<string, number>();
  for (const term of terms) {
    termCounts.set(term, (termCounts.get(term) ?? 0) + 1);
  }
  return { chunk, termCounts, length: terms.length };
}

function matches(chunk: Chunk, filters: Filters): boolean {
  return (
    (filters.grade === undefined || chunk.grade === filters.grade) &&
    (filters.unit === undefined || chunk.unit === filters.unit) &&
    (filters.lesson === undefined || chunk.lesson === filters.lesson)
  );
}
