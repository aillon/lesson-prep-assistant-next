export interface LLMClient {
  /** Sends the prompt and returns the model's reply. */
  generate(prompt: string): Promise<string>;
}
