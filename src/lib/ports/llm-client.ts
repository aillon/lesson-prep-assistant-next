export interface LLMClient {
  /** The model's name, for the request log. */
  readonly model: string;
  /**
   * Sends the prompt and returns the model's reply. Rejects with LlmTimeoutError when the
   * signal aborts, and with LlmUnavailableError when the model cannot be reached.
   */
  generate(prompt: string, signal: AbortSignal): Promise<string>;
}
