/** The model did not reply within the timeout. */
export class LlmTimeoutError extends Error {
  override name = "LlmTimeoutError";
}

/** The model could not be reached or refused the request. */
export class LlmUnavailableError extends Error {
  override name = "LlmUnavailableError";

  constructor(
    message: string,
    /** False when a second attempt would fail the same way, such as with a bad API key. */
    readonly retryable = true,
  ) {
    super(message);
  }
}

/** The model answered that it will not handle this request. Not an outage. */
export class LlmRefusalError extends LlmUnavailableError {
  override name = "LlmRefusalError";

  constructor(message: string) {
    super(message, false);
  }
}

/** The model was not called, because it failed repeatedly just before. */
export class CircuitOpenError extends LlmUnavailableError {
  override name = "CircuitOpenError";
}
