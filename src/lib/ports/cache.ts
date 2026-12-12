import type { AskResult } from "@/lib/domain/types";

/** Async so that a network cache (DynamoDB) fits the same port. */
export interface Cache {
  get(key: string): Promise<AskResult | undefined>;
  set(key: string, value: AskResult): Promise<void>;
}
