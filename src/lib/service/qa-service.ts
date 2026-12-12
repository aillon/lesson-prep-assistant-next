import type { AskResult, AskStatus, Filters, Passage, Source } from "@/lib/domain/types";
import type { Cache } from "@/lib/ports/cache";
import type { LLMClient } from "@/lib/ports/llm-client";
import type { Retriever } from "@/lib/ports/retriever";
import { ANSWER_PROMPT } from "@/lib/prompts/answer-prompt";
import { parseQuery } from "./query-parser";
import { passesRelevanceGate, type GateThresholds } from "./relevance-gate";

export const ATTRIBUTION =
  "Open Up Resources 6-8 Math, 1st and 2nd Editions, © Open Up Resources, licensed under CC BY 4.0, based on IM 6-8 Math authored by Illustrative Mathematics. Download at openupresources.org.";

const INSUFFICIENT = "INSUFFICIENT";
const SNIPPET_CHARS = 200;

export interface QaDependencies {
  retriever: Retriever;
  llm: LLMClient;
  cache: Cache;
  thresholds: GateThresholds;
  contentVersion: string;
  /** What is loaded, for example "Grade 6, Unit 2". */
  loadedScope: string;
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

    const cached = await this.deps.cache.get(key);
    if (cached) {
      return { ...cached, latencyMs: Date.now() - startedAt };
    }

    const outcome = await this.answer(question, parsed.searchText, filters);
    const result = { ...outcome, attribution: ATTRIBUTION, latencyMs: Date.now() - startedAt };
    await this.deps.cache.set(key, result);
    return result;
  }

  private async answer(question: string, searchText: string, filters: Filters): Promise<Outcome> {
    const { retriever, llm, thresholds } = this.deps;
    const search = await retriever.search(searchText, filters);
    const lessonExists = retriever.hasChunks(filters);
    if (!passesRelevanceGate(search, filters, lessonExists, thresholds)) {
      return this.notFound(search.passages);
    }

    const reply = (await llm.generate(buildPrompt(question, search.passages))).trim();
    if (reply === INSUFFICIENT) {
      return this.notFound(search.passages);
    }
    return outcome("answered", reply, search.passages);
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

/** Sources are in prompt order, so "[n]" in the answer is sources[n - 1]. */
function outcome(status: AskStatus, answer: string, passages: Passage[]): Outcome {
  return { status, answer, sources: passages.map(toSource) };
}

function toSource({ id, grade, unit, lesson, section, text, url, score }: Passage): Source {
  return { id, grade, unit, lesson, section, snippet: text.slice(0, SNIPPET_CHARS), url, score };
}
