/** The model did not reply within the timeout. */
export class LlmTimeoutError extends Error {
  override name = "LlmTimeoutError";
}

/** The model could not be reached or refused the request. */
export class LlmUnavailableError extends Error {
  override name = "LlmUnavailableError";
}

/** The model was not called, because it failed repeatedly just before. */
export class CircuitOpenError extends LlmUnavailableError {
  override name = "CircuitOpenError";
}
