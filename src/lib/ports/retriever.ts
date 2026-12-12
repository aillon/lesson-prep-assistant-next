import type { Filters, Passage } from "@/lib/domain/types";

export interface SearchResult {
  /** The distinct search terms of the question, matched or not. */
  queryTerms: string[];
  /** Best first. */
  passages: Passage[];
}

export interface Retriever {
  search(text: string, filters: Filters, limit?: number): Promise<SearchResult>;
  /** True if any loaded chunk is in scope of the filters (does Lesson 25 exist?). */
  hasChunks(filters: Filters): boolean;
}
