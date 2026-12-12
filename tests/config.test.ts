import { describe, expect, it } from "vitest";
import { loadConfig } from "@/lib/config";

describe("loadConfig", () => {
  it("uses the defaults when nothing is set", () => {
    expect(loadConfig({})).toEqual({
      LLM_PROVIDER: "mock",
      MOCK_LLM_MODE: "normal",
      CLAUDE_MODEL: "claude-haiku-5-5",
      LLM_TIMEOUT_MS: 10000,
      RELEVANCE_MIN_TERMS: 1,
      RELEVANCE_SCORE_FLOOR: 0.5,
      RELEVANCE_MIN_TERM_SHARE: 0.5,
      CACHE_TTL_S: 3600,
      MAX_QUESTION_CHARS: 500,
      CONTENT_VERSION: "g6-u2-v1",
    });
  });

  it("fails clearly when the claude provider has no API key", () => {
    expect(() => loadConfig({ LLM_PROVIDER: "claude", ANTHROPIC_API_KEY: "" })).toThrow(
      "ANTHROPIC_API_KEY is required when LLM_PROVIDER=claude",
    );
  });
});
