/**
 * The question flow, end to end: retrieval-augmented generation with caching, the gate,
 * citation verification, degraded mode and one log line per request.
 * Explained in CONCEPTS.md, sections 1, 3, 4 and 8 to 15. Decisions: D8 to D10, D14, D56 to D58.
 *
 * Search picks a few curriculum passages, and the model answers from those passages only,
 * citing them by number. This file holds that flow and nothing about Next.js. It reaches
 * search, the model and the cache through ports (interfaces), so tests run it with a mock
 * model and an adapter can be replaced without editing it (CONCEPTS.md, section 15).
 *
 * One question, in order:
 *   1. Parse it: "Lesson 3" becomes a filter (query-parser.ts).
 *   2. Look in the cache. A hit skips steps 3 to 7.
 *   3. Search for passages within the filters.
 *   4. Relevance gate: if search did not find enough, stop without calling the model.
 *   5. Build a prompt that numbers the passages, then call the model (call-model.ts).
 *   6. Check the reply: it either says the passages do not answer, or cites them.
 *   7. Store the result in the cache, unless it is degraded.
 *   8. Write one log line.
 *
 * What the caller gets back:
 *   answered   The model's answer, with at least one citation of a passage it was sent.
 *   not_found  The gate stopped the question (step 4), or the model replied INSUFFICIENT.
 *   degraded   The model failed, or cited no passage it was sent. The passages are still
 *              returned, so the teacher has something to work with.
 *   (thrown)   Anything unexpected is treated as a bug; the route turns it into a 503.
 *
 * Example: "What do students do in the cookie activity in Lesson 3?"
 *   filters      { lesson: 3 }
 *   search text  "What do students do in the cookie activity in ?"
 *   cache key    ["what do students do in the cookie activity in lesson 3?",null,null,3,"g6-u2-v1"]
 * Lesson 3 is loaded, so the gate passes it and the model sees the best Lesson 3 passages.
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

/** Required by the curriculum's CC BY 4.0 license, so every result carries it. */
export const ATTRIBUTION =
  "Open Up Resources 6-8 Math, 1st and 2nd Editions, © Open Up Resources, licensed under CC BY 4.0, based on IM 6-8 Math authored by Illustrative Mathematics. Download at openupresources.org.";

/** The exact reply the prompt asks for when the passages do not answer the question (D36). */
const INSUFFICIENT = "INSUFFICIENT";
// Matches "[2]". The leading space goes with a removed citation.
const CITATION = /\s*\[(\d+)\]/g;
/** Written for the teacher, so it says nothing about timeouts or errors (D57). */
const DEGRADED_ANSWER =
  "The summary isn't available right now. Here are the most relevant passages.";
/** How much of each passage a source card shows. The model gets the full text. */
const SNIPPET_CHARS = 200;

/**
 * Everything the service needs, passed in through the constructor. container.ts chooses the
 * real implementations; tests pass their own.
 */
export interface QaDependencies {
  /**
   * The search half of retrieval-augmented generation (CONCEPTS.md, section 1). Given text and
   * filters, it returns the question's search terms and up to 5 passages, best first. Today it
   * is BM25 keyword ranking (section 7) over one chunk per lesson section (section 5), with
   * stopwords dropped and words stemmed (section 6). A port, so OpenSearch could replace it.
   */
  retriever: Retriever;
  /**
   * The generation half: turns a prompt into a reply. A port with a mock and a Claude adapter,
   * chosen by LLM_PROVIDER. It fails with a timeout or unavailable error (sections 10 and 13).
   */
  llm: LLMClient;
  /**
   * Remembers results for repeated questions, which saves a model call (section 4). In memory
   * today, per server instance. It fails open: an error here never fails the request.
   */
  cache: Cache;
  /**
   * The relevance gate's three minimums for the best passage (section 8). They apply only when
   * the question names no lesson. Set by environment variables:
   *   minTerms      RELEVANCE_MIN_TERMS        query terms the passage must contain
   *   scoreFloor    RELEVANCE_SCORE_FLOOR      lowest BM25 score it may have
   *   minTermShare  RELEVANCE_MIN_TERM_SHARE   fraction of the question's terms it must contain
   * The share does most of the work: an off-topic question can still score high on one rare
   * word (D35, D40).
   */
  thresholds: GateThresholds;
  /** Part of the cache key, so new content does not get old answers. */
  contentVersion: string;
  /** What is loaded, for example "Grade 6, Unit 2". */
  loadedScope: string;
  /**
   * The circuit breaker (section 11): after 5 failures in 60 seconds, the model is skipped for
   * 30 seconds. Shared across requests, because it remembers recent failures.
   */
  breaker: CircuitBreaker;
  /** The limit for each model call attempt, so a retry gets a fresh one (section 10). */
  timeoutMs: number;
  /** Where the request's log entry goes: one JSON line per question (section 14). */
  log: (entry: RequestLog) => void;
}

/** Why a result is degraded. Logged, never shown to the teacher. */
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
  /** The first source's score, or null when there are no sources. */
  topScore?: number | null;
  cacheHit: boolean;
  model: string;
  degradedReason?: DegradedReason;
  cacheError?: string;
}

/**
 * The part of a result that the steps below decide. `ask` adds the attribution and latency
 * in one place, so no exit path can leave them out.
 */
type Outcome = Pick<AskResult, "status" | "answer" | "sources">;

/** The question flow (flow B in ARCHITECTURE.md). */
export class QaService {
  constructor(private readonly deps: QaDependencies) {}

  /**
   * The one public method. Answers from the cache when it can, otherwise runs the full flow,
   * and logs the request once.
   *
   * `answered` and `not_found` are both cached. `degraded` is not, so the next request tries
   * the model again. A hit reports its own latency, not the original request's.
   * Two identical questions that arrive together both call the model.
   */
  async ask(question: string, requestFilters: Filters = {}): Promise<AskResult> {
    const startedAt = Date.now();
    // Query parsing (section 3): pulls "Lesson 3" out of the words as a filter, because a
    // filter is far more precise than searching for "3".
    const parsed = parseQuery(question);
    // A filter sent with the request beats a lesson named in the question (D56).
    const filters = { ...parsed.filters, ...requestFilters };
    const key = this.cacheKey(question, filters);
    // Structured logging (section 14): each step adds to this entry, and it is written once
    // at the end. It never holds the question text, which might name a student.
    const entry: RequestLog = {
      requestId: crypto.randomUUID(),
      timings: {},
      cacheHit: false,
      model: this.deps.llm.model,
    };

    // A cache hit skips search, the gate and the model. `??` runs the right side only on a miss.
    const cached = await this.readCache(key, entry);
    const outcome = cached ?? (await this.answer(question, parsed.searchText, filters, entry));
    // Set on hits and misses alike, so a hit reports its own latency.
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

  /**
   * The cache-miss path: search, then the gate. The gate runs before any model call, which
   * saves time and money and removes the main cause of invented answers (D8).
   *
   * Search gets the parsed text; the model later gets the question as the teacher typed it.
   */
  private async answer(
    question: string,
    searchText: string,
    filters: Filters,
    entry: RequestLog,
  ): Promise<Outcome> {
    // `retriever` finds the passages; `thresholds` are the minimums the gate holds the best one
    // to. Both are described in QaDependencies above. (This is destructuring: two local
    // variables taken from the fields of the same name, like `var retriever = deps.retriever()`.)
    const { retriever, thresholds } = this.deps;
    const searchStartedAt = Date.now();
    // Retrieval. `search.passages` holds up to 5 chunks, ranked by BM25; `search.queryTerms`
    // holds the stemmed words searched for, which the gate needs for the term share. A named
    // lesson with no terms left ("What is Lesson 5 about?") returns its first 5 chunks (D54).
    const search = await retriever.search(searchText, filters);
    entry.timings.search = Date.now() - searchStartedAt;
    // Lets the gate tell "Lesson 3" from a lesson that was never loaded (D42).
    const lessonExists = retriever.hasChunks(filters);
    // Gate, layer one (section 8). Nothing found: blocked. A named lesson: passes if it exists.
    // No lesson named: the best passage must meet all three thresholds.
    if (!passesRelevanceGate(search, filters, lessonExists, thresholds)) {
      return this.notFound(search.passages);
    }

    // Generation: the model sees only these passages (section 1).
    return this.answerFromModel(question, search.passages, entry);
  }

  /**
   * Calls the model and checks what comes back. A reply is not trusted as it arrives: it must
   * be the INSUFFICIENT marker or cite at least one passage that was sent.
   *
   * The marker has to match exactly. A reply that adds words to it is treated as an ordinary
   * answer and goes to the citation check.
   */
  private async answerFromModel(
    question: string,
    passages: Passage[],
    entry: RequestLog,
  ): Promise<Outcome> {
    const { llm, breaker, timeoutMs } = this.deps;
    const startedAt = Date.now();
    let reply: string;
    try {
      // Grounding (section 9): the prompt allows these numbered passages and nothing else.
      const prompt = buildPrompt(question, passages);
      // Circuit breaker, then a timeout per attempt and one jittered retry (sections 10, 11).
      reply = (await callModel(llm, prompt, breaker, timeoutMs)).trim();
    } catch (error) {
      // Only expected model failures degrade. Catching everything would hide real defects.
      // Anything else is a bug and reaches the route's 503.
      // Refusal and open-circuit errors are subclasses of LlmUnavailableError, so they pass too.
      if (!(error instanceof LlmTimeoutError || error instanceof LlmUnavailableError)) {
        throw error;
      }
      // Degraded mode (section 13): no summary, but the teacher still gets the passages.
      entry.degradedReason = degradedReason(error);
      return outcome("degraded", DEGRADED_ANSWER, passages);
    } finally {
      entry.timings.llm = Date.now() - startedAt;
    }

    // The gate's second layer: the model says the passages do not answer the question.
    if (reply === INSUFFICIENT) {
      return this.notFound(passages);
    }
    // Citation verification (section 12): drop any [n] that points to no passage we sent.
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
      // Expired entries (CACHE_TTL_S) come back as undefined, the same as never stored.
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

  /** Fails open too: the teacher already has a result, so a failed write is only logged. */
  private async writeCache(key: string, result: AskResult, entry: RequestLog): Promise<void> {
    try {
      await this.deps.cache.set(key, result);
    } catch (error) {
      entry.cacheError = String(error);
    }
  }

  /**
   * Still helpful when there is no answer: show the closest passages if search matched any,
   * otherwise say what is loaded, so the teacher knows why.
   */
  private notFound(closest: Passage[]): Outcome {
    const answer =
      closest.length > 0
        ? "I couldn't find that in the lesson materials. These passages are the closest matches."
        : `I couldn't find that. Only ${this.deps.loadedScope} is loaded.`;
    return outcome("not_found", answer, closest);
  }

  /**
   * Everything that should change the answer: the question, the merged filters and the content
   * version. Only case and spacing are ignored, so rewording a question is a miss.
   *
   * The model and prompt are not in the key. A restart clears the in-memory cache, but a
   * shared cache that outlives a deploy would need them.
   */
  private cacheKey(question: string, { grade, unit, lesson }: Filters): string {
    // Not the search normalizer: it drops words, which would merge different questions.
    const normalized = question.toLowerCase().replace(/\s+/g, " ").trim();
    // An array rather than joined strings, so no question text can collide with another key.
    // A new CONTENT_VERSION changes every key, so old answers are not reused (D15).
    return JSON.stringify([normalized, grade, unit, lesson, this.deps.contentVersion]);
  }
}

/** Numbers the passages from 1. These are the numbers the model's citations refer to. */
function buildPrompt(question: string, passages: Passage[]): string {
  const numbered = passages
    .map((p, index) => `[${index + 1}] Lesson ${p.lesson}, ${p.section}\n${p.text}`)
    .join("\n\n");
  const values = { passages: numbered, question };
  // A replacer function, because a replacement string would treat "$" in the math specially.
  // One pass over the template, so "{question}" inside a passage is left alone.
  return ANSWER_PROMPT.replace(
    /\{(passages|question)\}/g,
    (_, name: keyof typeof values) => values[name],
  );
}

/** Turns a model error into its log reason. */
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
 *
 * Limits: this checks that the number was sent, not that the passage supports the statement.
 * It reads one number per bracket, so "[1, 2]" is not counted as a citation (D57).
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

/** A passage as the API returns it: a snippet instead of the full text, and a rounded score. */
function toSource({ id, grade, unit, lesson, section, text, url, score }: Passage): Source {
  const snippet = text.slice(0, SNIPPET_CHARS);
  return { id, grade, unit, lesson, section, snippet, url, score: Math.round(score * 100) / 100 };
}
