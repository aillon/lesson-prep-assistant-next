/**
 * LLMClient adapter for the Claude API, with SDK errors mapped to the two domain errors
 * (toLlmError). Explained in CONCEPTS.md, sections 10 and 15. Decisions: D12, D22, D58.
 */

import Anthropic from "@anthropic-ai/sdk";
import { LlmRefusalError, LlmTimeoutError, LlmUnavailableError } from "@/lib/domain/errors";
import type { LLMClient } from "@/lib/ports/llm-client";

// Covers the model's thinking as well as the answer.
const MAX_TOKENS = 4096;

/** The real model, through the Claude API (D22). */
export class ClaudeLlm implements LLMClient {
  private readonly client: Anthropic;

  constructor(
    apiKey: string | undefined,
    readonly model: string,
    timeoutMs: number,
  ) {
    // No SDK retries: callModel owns the one retry policy (D12).
    this.client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 0 });
  }

  async generate(prompt: string, signal: AbortSignal): Promise<string> {
    let message: Anthropic.Message;
    try {
      message = await this.client.messages.create(
        {
          model: this.model,
          max_tokens: MAX_TOKENS,
          // Less thinking, so answers fit the time budget (D58).
          output_config: { effort: "low" },
          messages: [{ role: "user", content: prompt }],
        },
        { signal },
      );
    } catch (error) {
      throw toLlmError(error, signal);
    }

    if (message.stop_reason === "refusal") {
      throw new LlmRefusalError("The model refused the request.");
    }
    // By type, not position: the reply can start with a thinking block.
    return message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
  }
}

/** Turns an SDK error into a domain error. Anything unknown is returned as it is. */
export function toLlmError(error: unknown, signal: AbortSignal): unknown {
  // Checked first: the SDK's timeout error is also a connection error.
  if (signal.aborted || error instanceof Anthropic.APIConnectionTimeoutError) {
    return new LlmTimeoutError("The model timed out.");
  }
  if (!(error instanceof Anthropic.APIError)) {
    return error;
  }
  // A connection error has no status.
  const status: number | undefined = error.status;
  const retryable = status === undefined || status === 429 || status >= 500;
  return new LlmUnavailableError(`The model call failed: ${error.message}`, retryable);
}
