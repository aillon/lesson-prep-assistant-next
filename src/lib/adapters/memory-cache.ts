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
