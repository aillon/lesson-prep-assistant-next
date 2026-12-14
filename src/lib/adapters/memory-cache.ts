/**
 * Cache adapter: an in-memory Map with a time to live. The key and the fail-open rule live in
 * qa-service.ts. Explained in CONCEPTS.md, section 4. Decisions: D14, D21, D56.
 */

import type { AskResult } from "@/lib/domain/types";
import type { Cache } from "@/lib/ports/cache";

/** Per server instance, lost on restart. Expired entries are removed when read. */
export class MemoryCache implements Cache {
  private readonly entries = new Map<string, { value: AskResult; expiresAt: number }>();

  constructor(private readonly ttlSeconds: number) {}

  async get(key: string): Promise<AskResult | undefined> {
    const entry = this.entries.get(key);
    if (entry && Date.now() >= entry.expiresAt) {
      this.entries.delete(key);
      return undefined;
    }
    return entry?.value;
  }

  async set(key: string, value: AskResult): Promise<void> {
    this.entries.set(key, { value, expiresAt: Date.now() + this.ttlSeconds * 1000 });
  }
}
