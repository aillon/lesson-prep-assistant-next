/**
 * The question flow, end to end: retrieval-augmented generation with caching, the gate,
 * citation verification, degraded mode and one log line per request.
 * Explained in CONCEPTS.md, sections 1, 4, 8, 9, 12, 13 and 14. Decisions: D8 to D10, D14, D56 to D58.
 */

import {
  CircuitOpenError,
  LlmRefusalError,
  LlmTimeoutError,
  LlmUnavailableError,
} from "@/lib/domain/errors";
import type { AskResult, AskStatus, Filters, Passage, Source } from "@/lib/domain/types";
import type { Cache } from "@/lib/ports/cache";
import type { LLMClient } from "@/lib/ports/llm-client";
import type { Retriever } from "@/lib/ports/retriever";
import { ANSWER_PROMPT } from "@/lib/prompts/answer-prompt";
import { callModel } from "./call-model";
import type { CircuitBreaker } from "./circuit-breaker";
import { parseQuery } from "./query-parser";
import { passesRelevanceGate, type GateThresholds } from "./relevance-gate";

export const ATTRIBUTION =
  "Open Up Resources 6-8 Math, 1st and 2nd Editions, © Open Up Resources, licensed under CC BY 4.0, based on IM 6-8 Math authored by Illustrative Mathematics. Download at openupresources.org.";

const INSUFFICIENT = "INSUFFICIENT";
// The leading space goes with a removed citation.
const CITATION = /\s*\[(\d+)\]/g;
const DEGRADED_ANSWER =
  "The summary isn't available right now. Here are the most relevant passages.";
const SNIPPET_CHARS = 200;

export interface QaDependencies {
  retriever: Retriever;
  llm: LLMClient;
  cache: Cache;
  thresholds: GateThresholds;
  contentVersion: string;
  /** What is loaded, for example "Grade 6, Unit 2". */
  loadedScope: string;
  breaker: CircuitBreaker;
  timeoutMs: number;
  log: (entry: RequestLog) => void;
}

export type DegradedReason =
  | "llm_timeout"
  | "llm_unavailable"
  | "llm_refusal"
  | "circuit_open"
  | "invalid_citations";

/** One line per question. It never holds the question itself. */
export interface RequestLog {
  requestId: string;
  status?: AskStatus;
  /** Milliseconds per step; a step that did not run is absent. */
  timings: { cache?: number; search?: number; llm?: number; total?: number };
  topScore?: number | null;
  cacheHit: boolean;
  model: string;
  degradedReason?: DegradedReason;
  cacheError?: string;
}

type Outcome = Pick<AskResult, "status" | "answer" | "sources">;

/** The question flow (flow B in ARCHITECTURE.md). */
export class QaService {
  constructor(private readonly deps: QaDependencies) {}

  async ask(question: string, requestFilters: Filters = {}): Promise<AskResult> {
    const startedAt = Date.now();
    const parsed = parseQuery(question);
    // A filter sent with the request beats a lesson named in the question (D56).
    const filters = { ...parsed.filters, ...requestFilters };
    const key = this.cacheKey(question, filters);
    const entry: RequestLog = {
      requestId: crypto.randomUUID(),
      timings: {},
      cacheHit: false,
      model: this.deps.llm.model,
    };

    const cached = await this.readCache(key, entry);
    const outcome = cached ?? (await this.answer(question, parsed.searchText, filters, entry));
    const result = { ...outcome, attribution: ATTRIBUTION, latencyMs: Date.now() - startedAt };
    // A degraded result is not cached, or an outage would outlast itself (D56).
    if (!cached && result.status !== "degraded") {
      await this.writeCache(key, result, entry);
    }

    entry.status = result.status;
    entry.topScore = result.sources[0]?.score ?? null;
    entry.timings.total = Date.now() - startedAt;
    this.deps.log(entry);
    return result;
  }

  private async answer(
    question: string,
    searchText: string,
    filters: Filters,
    entry: RequestLog,
  ): Promise<Outcome> {
    const { retriever, thresholds } = this.deps;
    const searchStartedAt = Date.now();
    const search = await retriever.search(searchText, filters);
    entry.timings.search = Date.now() - searchStartedAt;
    const lessonExists = retriever.hasChunks(filters);
    if (!passesRelevanceGate(search, filters, lessonExists, thresholds)) {
      return this.notFound(search.passages);
    }

    return this.answerFromModel(question, search.passages, entry);
  }

  private async answerFromModel(
    question: string,
    passages: Passage[],
    entry: RequestLog,
  ): Promise<Outcome> {
    const { llm, breaker, timeoutMs } = this.deps;
    const startedAt = Date.now();
    let reply: string;
    try {
      const prompt = buildPrompt(question, passages);
      reply = (await callModel(llm, prompt, breaker, timeoutMs)).trim();
    } catch (error) {
      // Anything else is a bug and reaches the route's 503.
      if (!(error instanceof LlmTimeoutError || error instanceof LlmUnavailableError)) {
        throw error;
      }
      entry.degradedReason = degradedReason(error);
      return outcome("degraded", DEGRADED_ANSWER, passages);
    } finally {
      entry.timings.llm = Date.now() - startedAt;
    }

    if (reply === INSUFFICIENT) {
      return this.notFound(passages);
    }
    const verified = verifyCitations(reply, passages.length);
    if (!verified) {
      entry.degradedReason = "invalid_citations";
      return outcome("degraded", DEGRADED_ANSWER, passages);
    }
    return outcome("answered", verified, passages);
  }

  /** The cache fails open (D14): an error counts as a miss. */
  private async readCache(key: string, entry: RequestLog): Promise<AskResult | undefined> {
    const startedAt = Date.now();
    try {
      const cached = await this.deps.cache.get(key);
      entry.cacheHit = cached !== undefined;
      return cached;
    } catch (error) {
      entry.cacheError = String(error);
      return undefined;
    } finally {
      entry.timings.cache = Date.now() - startedAt;
    }
  }

  private async writeCache(key: string, result: AskResult, entry: RequestLog): Promise<void> {
    try {
      await this.deps.cache.set(key, result);
    } catch (error) {
      entry.cacheError = String(error);
    }
  }

  private notFound(closest: Passage[]): Outcome {
    const answer =
      closest.length > 0
        ? "I couldn't find that in the lesson materials. These passages are the closest matches."
        : `I couldn't find that. Only ${this.deps.loadedScope} is loaded.`;
    return outcome("not_found", answer, closest);
  }

  private cacheKey(question: string, { grade, unit, lesson }: Filters): string {
    // Not the search normalizer: it drops words, which would merge different questions.
    const normalized = question.toLowerCase().replace(/\s+/g, " ").trim();
    return JSON.stringify([normalized, grade, unit, lesson, this.deps.contentVersion]);
  }
}

function buildPrompt(question: string, passages: Passage[]): string {
  const numbered = passages
    .map((p, index) => `[${index + 1}] Lesson ${p.lesson}, ${p.section}\n${p.text}`)
    .join("\n\n");
  const values = { passages: numbered, question };
  // A replacer function, because a replacement string would treat "$" in the math specially.
  return ANSWER_PROMPT.replace(
    /\{(passages|question)\}/g,
    (_, name: keyof typeof values) => values[name],
  );
}

function degradedReason(error: LlmTimeoutError | LlmUnavailableError): DegradedReason {
  if (error instanceof LlmTimeoutError) {
    return "llm_timeout";
  }
  // Checked first: both of these are also an LlmUnavailableError.
  if (error instanceof LlmRefusalError) {
    return "llm_refusal";
  }
  return error instanceof CircuitOpenError ? "circuit_open" : "llm_unavailable";
}

/**
 * Removes citations of passages that were not sent (D10). Undefined if no valid one is left.
 */
function verifyCitations(reply: string, passageCount: number): string | undefined {
  let validCount = 0;
  const verified = reply.replace(CITATION, (citation, number) => {
    const sent = Number(number) >= 1 && Number(number) <= passageCount;
    validCount += sent ? 1 : 0;
    return sent ? citation : "";
  });
  return validCount > 0 ? verified.trim() : undefined;
}

/** Sources are in prompt order, so "[n]" in the answer is sources[n - 1]. */
function outcome(status: AskStatus, answer: string, passages: Passage[]): Outcome {
  return { status, answer, sources: passages.map(toSource) };
}

function toSource({ id, grade, unit, lesson, section, text, url, score }: Passage): Source {
  const snippet = text.slice(0, SNIPPET_CHARS);
  return { id, grade, unit, lesson, section, snippet, url, score: Math.round(score * 100) / 100 };
}
