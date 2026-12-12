import type { LLMClient } from "@/lib/ports/llm-client";

// The "[1] ..." header line of the first passage, as the service writes it into the prompt.
const FIRST_PASSAGE = /^\[1\] (.+)$/m;

/** Stands in for the real model: deterministic, free and offline (D16). */
export class MockLlm implements LLMClient {
  async generate(prompt: string): Promise<string> {
    const header = FIRST_PASSAGE.exec(prompt)?.[1] ?? "the passages";
    return `Mock answer based on ${header} [1]`;
  }
}
