import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { toLlmError } from "@/lib/adapters/claude-llm";
import { LlmTimeoutError, LlmUnavailableError } from "@/lib/domain/errors";

const signal = new AbortController().signal;

/** The error the SDK raises for an HTTP response with this status. */
function httpError(status: number) {
  return Anthropic.APIError.generate(status, undefined, "failed", new Headers());
}

describe("toLlmError", () => {
  it("maps the SDK's timeout to a timeout", () => {
    const error = new Anthropic.APIConnectionTimeoutError();

    expect(toLlmError(error, signal)).toBeInstanceOf(LlmTimeoutError);
  });

  it("maps a call stopped by our own signal to a timeout", () => {
    const error = new Anthropic.APIUserAbortError();

    expect(toLlmError(error, AbortSignal.abort())).toBeInstanceOf(LlmTimeoutError);
  });

  it.each([
    ["a connection error", new Anthropic.APIConnectionError({ cause: undefined }), true],
    ["429", httpError(429), true],
    ["500", httpError(500), true],
    ["401", httpError(401), false],
  ])("maps %s to unavailable, retryable: %s", (_, error, retryable) => {
    const mapped = toLlmError(error, signal);

    expect(mapped).toBeInstanceOf(LlmUnavailableError);
    expect(mapped).toHaveProperty("retryable", retryable);
  });

  it("leaves an unknown error as it is", () => {
    const error = new TypeError("a bug");

    expect(toLlmError(error, signal)).toBe(error);
  });
});
