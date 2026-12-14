/**
 * Config validation: every setting checked once, with defaults; an empty variable counts as unset.
 * Explained in CONCEPTS.md, section 2. Decisions: D50, D53, D58.
 */

import { z } from "zod";

const configSchema = z
  .object({
    LLM_PROVIDER: z.enum(["mock", "claude"]).default("mock"),
    MOCK_LLM_MODE: z.enum(["normal", "slow", "down", "garbage"]).default("normal"),
    ANTHROPIC_API_KEY: z.string().optional(),
    CLAUDE_MODEL: z.string().default("claude-haiku-5-5"),
    LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
    RELEVANCE_MIN_TERMS: z.coerce.number().int().positive().default(1),
    RELEVANCE_SCORE_FLOOR: z.coerce.number().nonnegative().default(0.5),
    RELEVANCE_MIN_TERM_SHARE: z.coerce.number().min(0).max(1).default(0.5),
    CACHE_TTL_S: z.coerce.number().int().positive().default(3600),
    MAX_QUESTION_CHARS: z.coerce.number().int().positive().default(500),
    CONTENT_VERSION: z.string().default("g6-u2-v1"),
  })
  .refine((config) => config.LLM_PROVIDER !== "claude" || config.ANTHROPIC_API_KEY, {
    path: ["ANTHROPIC_API_KEY"],
    message: "ANTHROPIC_API_KEY is required when LLM_PROVIDER=claude",
  });

export type Config = z.infer<typeof configSchema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  // An empty variable counts as unset; otherwise "" would be coerced to the number 0.
  const setVariables = Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== ""),
  );

  const result = configSchema.safeParse(setVariables);
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
