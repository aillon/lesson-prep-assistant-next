import type { Config } from "@/lib/config";
import { LlmTimeoutError, LlmUnavailableError } from "@/lib/domain/errors";
import type { LLMClient } from "@/lib/ports/llm-client";

// The "[1] ..." header line of the first passage, as the service writes it into the prompt.
const FIRST_PASSAGE = /^\[1\] (.+)$/m;

export type MockLlmMode = Config["MOCK_LLM_MODE"];

/** Stands in for the real model: deterministic, free and offline, with failure modes (D16). */
export class MockLlm implements LLMClient {
  readonly model = "mock";

  constructor(private readonly mode: MockLlmMode = "normal") {}

  async generate(prompt: string, signal: AbortSignal): Promise<string> {
    switch (this.mode) {
      case "slow":
        return neverReply(signal);
      case "down":
        throw new LlmUnavailableError("The mock model is down.");
      case "garbage":
        return "Mock answer citing a passage that was never sent [9]";
      case "normal": {
        const header = FIRST_PASSAGE.exec(prompt)?.[1] ?? "the passages";
        return `Mock answer based on ${header} [1]`;
      }
    }
  }
}

/** Waits past any timeout: it only ends when the caller's signal aborts. */
function neverReply(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(new LlmTimeoutError("The model timed out.")));
  });
}
