/**
 * One model call with its safety net: circuit breaker, a timeout per attempt, and one jittered
 * retry for fast, retryable failures. Explained in CONCEPTS.md, sections 10 and 11.
 * Decisions: D12, D57, D58.
 */

import { CircuitOpenError, LlmRefusalError, LlmUnavailableError } from "@/lib/domain/errors";
import type { LLMClient } from "@/lib/ports/llm-client";
import type { CircuitBreaker } from "./circuit-breaker";

const RETRY_MIN_MS = 200;
const RETRY_JITTER_MS = 300;

/** One model call with its safety net: circuit breaker, timeout and one retry (D12). */
export async function callModel(
  llm: LLMClient,
  prompt: string,
  breaker: CircuitBreaker,
  timeoutMs: number,
): Promise<string> {
  // Outside the try: a skipped call is never retried or counted as a failure.
  if (breaker.isOpen()) {
    throw new CircuitOpenError("The circuit breaker is open.");
  }
  try {
    return await generateWithRetry(llm, prompt, timeoutMs);
  } catch (error) {
    // A refusal means the model is up, so it does not count toward opening the breaker.
    if (!(error instanceof LlmRefusalError)) {
      breaker.recordFailure();
    }
    throw error;
  }
}

/** Retries fast, temporary failures only. A timeout already cost the full wait. */
async function generateWithRetry(llm: LLMClient, prompt: string, timeoutMs: number) {
  try {
    return await llm.generate(prompt, AbortSignal.timeout(timeoutMs));
  } catch (error) {
    if (!(error instanceof LlmUnavailableError && error.retryable)) {
      throw error;
    }
    // Jitter: many requests that failed together do not all retry at the same moment.
    const delayMs = RETRY_MIN_MS + Math.random() * RETRY_JITTER_MS;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return llm.generate(prompt, AbortSignal.timeout(timeoutMs));
  }
}
