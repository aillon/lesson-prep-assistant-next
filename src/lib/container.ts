/**
 * Ports and adapters: the only place that picks concrete adapters, built once per server
 * instance on the first request. Explained in CONCEPTS.md, section 15. Decisions: D13, D17, D56.
 */

import { Bm25Retriever } from "@/lib/adapters/bm25-retriever";
import { ClaudeLlm } from "@/lib/adapters/claude-llm";
import { MemoryCache } from "@/lib/adapters/memory-cache";
import { MockLlm } from "@/lib/adapters/mock-llm";
import { loadConfig, type Config } from "@/lib/config";
import { loadChunks } from "@/lib/domain/load-chunks";
import type { Chunk } from "@/lib/domain/types";
import type { LLMClient } from "@/lib/ports/llm-client";
import { CircuitBreaker } from "@/lib/service/circuit-breaker";
import { QaService } from "@/lib/service/qa-service";

interface Container {
  config: Config;
  chunkCount: number;
  qaService: QaService;
}

// Built on first use and then reused, like a lazy singleton bean. Building on first use
// means bad config or data reaches the route's error handling instead of crashing the import.
let container: Container | undefined;

function getContainer(): Container {
  container ??= build(loadConfig(), loadChunks());
  return container;
}

function build(config: Config, chunks: Chunk[]): Container {
  const qaService = new QaService({
    retriever: new Bm25Retriever(chunks),
    llm: createLlm(config),
    cache: new MemoryCache(config.CACHE_TTL_S),
    thresholds: {
      minTerms: config.RELEVANCE_MIN_TERMS,
      scoreFloor: config.RELEVANCE_SCORE_FLOOR,
      minTermShare: config.RELEVANCE_MIN_TERM_SHARE,
    },
    contentVersion: config.CONTENT_VERSION,
    loadedScope: describeScope(chunks),
    breaker: new CircuitBreaker(),
    timeoutMs: config.LLM_TIMEOUT_MS,
    log: (entry) => console.log(JSON.stringify(entry)),
  });
  return { config, chunkCount: chunks.length, qaService };
}

function createLlm(config: Config): LLMClient {
  if (config.LLM_PROVIDER === "claude") {
    // The config check guarantees the key is set for this provider.
    return new ClaudeLlm(config.ANTHROPIC_API_KEY, config.CLAUDE_MODEL, config.LLM_TIMEOUT_MS);
  }
  return new MockLlm(config.MOCK_LLM_MODE);
}

function describeScope(chunks: Chunk[]): string {
  const units = new Set(chunks.map((chunk) => `Grade ${chunk.grade}, Unit ${chunk.unit}`));
  return [...units].join("; ");
}

export function getQaService(): QaService {
  return getContainer().qaService;
}

export function getConfig(): Config {
  return getContainer().config;
}

export function getHealth() {
  const { chunkCount, config } = getContainer();
  return { status: "ok", chunks: chunkCount, contentVersion: config.CONTENT_VERSION };
}
