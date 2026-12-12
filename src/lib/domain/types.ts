/** One curriculum section of one lesson. */
export interface Chunk {
  id: string;
  grade: number;
  unit: number;
  lesson: number;
  lessonTitle: string;
  section: string;
  url: string;
  text: string;
}

/** A chunk returned by search. */
export interface Passage extends Chunk {
  score: number;
  matchedTerms: string[];
}

export interface Filters {
  grade?: number;
  unit?: number;
  lesson?: number;
}

export type AskStatus = "answered" | "not_found" | "degraded";

/** A passage as the API returns it. */
export interface Source {
  id: string;
  grade: number;
  unit: number;
  lesson: number;
  section: string;
  snippet: string;
  url: string;
  score: number;
}

export interface AskResult {
  status: AskStatus;
  answer: string;
  sources: Source[];
  attribution: string;
  latencyMs: number;
}
