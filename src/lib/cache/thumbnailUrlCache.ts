/**
 * Bounded Decrypted `Blob` ObjectURL LRU Cache (`ThumbnailUrlCache`)
 *
 * Prevents browser memory leaks when scrubbing thousands of encrypted photos:
 * - Deduplicates concurrent decrypt requests for the same `cacheKey`
 * - Evicts oldest entries beyond `maxEntries` (default 400), calling `revokeUrl`
 * - Purges and revokes 100% of cached URLs on vault `Retract` lock / logout
 */

export interface UrlAdapter {
  createUrl: (blob: Blob) => string;
  revokeUrl: (url: string) => void;
}

const defaultUrlAdapter: UrlAdapter = {
  createUrl: (blob) => URL.createObjectURL(blob),
  revokeUrl: (url) => URL.revokeObjectURL(url),
};

export class ThumbnailUrlCache {
  private readonly maxEntries: number;
  private readonly adapter: UrlAdapter;
  private readonly lru = new Map<string, string>();
  private readonly inFlight = new Map<string, Promise<string>>();

  constructor(maxEntries = 400, adapter: UrlAdapter = defaultUrlAdapter) {
    this.maxEntries = Math.max(8, maxEntries);
    this.adapter = adapter;
  }

  get size(): number {
    return this.lru.size;
  }

  peek(key: string): string | undefined {
    const existing = this.lru.get(key);
    if (existing !== undefined) {
      this.lru.delete(key);
      this.lru.set(key, existing);
    }
    return existing;
  }

  async getOrLoad(key: string, loader: () => Promise<Blob>): Promise<string> {
    const cached = this.peek(key);
    if (cached !== undefined) return cached;

    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const task = (async () => {
      try {
        const blob = await loader();
        // Re-check in case another call populated or cache cleared
        const recheck = this.peek(key);
        if (recheck !== undefined) return recheck;

        const url = this.adapter.createUrl(blob);
        this.insert(key, url);
        return url;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, task);
    return task;
  }

  private insert(key: string, url: string): void {
    if (this.lru.has(key)) {
      const prev = this.lru.get(key)!;
      this.lru.delete(key);
      if (prev !== url) this.adapter.revokeUrl(prev);
    }
    this.lru.set(key, url);

    while (this.lru.size > this.maxEntries) {
      const oldestKey = this.lru.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      const evictedUrl = this.lru.get(oldestKey)!;
      this.lru.delete(oldestKey);
      this.adapter.revokeUrl(evictedUrl);
    }
  }

  evict(key: string): void {
    const url = this.lru.get(key);
    if (url !== undefined) {
      this.lru.delete(key);
      this.adapter.revokeUrl(url);
    }
  }

  clearAll(): void {
    for (const url of this.lru.values()) {
      this.adapter.revokeUrl(url);
    }
    this.lru.clear();
    this.inFlight.clear();
  }
}

export const globalThumbnailCache = new ThumbnailUrlCache(400);
