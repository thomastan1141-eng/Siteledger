type CacheEntry<T> = {
  data: T;
  fetchedAt: number;
  staleTimeMs: number;
};

export type FetchOptions = {
  force?: boolean;
  /** When true, stale entries still return data while revalidating. */
  revalidate?: boolean;
  staleTimeMs?: number;
  /** Drop result if generation changed before write (logout / uid switch). */
  generation?: number;
  currentGeneration?: () => number;
};

const DEFAULT_MAX_ENTRIES = 600;

export class MemoryCache {
  private entries = new Map<string, CacheEntry<unknown>>();
  private order: string[] = [];
  private inflight = new Map<string, Promise<unknown>>();
  private maxEntries: number;

  constructor(maxEntries = DEFAULT_MAX_ENTRIES) {
    this.maxEntries = maxEntries;
  }

  get<T>(key: string): CacheEntry<T> | undefined {
    const hit = this.entries.get(key);
    return hit as CacheEntry<T> | undefined;
  }

  set<T>(key: string, data: T, staleTimeMs: number) {
    if (this.entries.has(key)) {
      const idx = this.order.indexOf(key);
      if (idx >= 0) this.order.splice(idx, 1);
    }
    this.entries.set(key, { data, fetchedAt: Date.now(), staleTimeMs });
    this.order.push(key);
    while (this.order.length > this.maxEntries) {
      const oldest = this.order.shift();
      if (oldest) this.entries.delete(oldest);
    }
  }

  invalidate(key: string) {
    this.entries.delete(key);
    const idx = this.order.indexOf(key);
    if (idx >= 0) this.order.splice(idx, 1);
  }

  invalidateByScope(prefix: string) {
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) this.invalidate(key);
    }
    for (const key of [...this.inflight.keys()]) {
      if (key.startsWith(prefix)) this.inflight.delete(key);
    }
  }

  clear() {
    this.entries.clear();
    this.order = [];
    this.inflight.clear();
  }

  isFresh(entry: CacheEntry<unknown>) {
    if (!Number.isFinite(entry.staleTimeMs)) return true;
    return Date.now() - entry.fetchedAt < entry.staleTimeMs;
  }

  /** Return data only when an entry exists and is within staleTime. */
  peekFresh<T>(key: string): T | undefined {
    const existing = this.get<T>(key);
    if (!existing || !this.isFresh(existing)) return undefined;
    return existing.data;
  }

  /** Return cached data even when stale (for SWR initial render). */
  peek<T>(key: string): { data: T; fresh: boolean } | undefined {
    const existing = this.get<T>(key);
    if (!existing) return undefined;
    return {
      data: existing.data,
      fresh: this.isFresh(existing),
    };
  }

  async fetch<T>(
    key: string,
    fetcher: () => Promise<T>,
    options: FetchOptions = {},
  ): Promise<{ data: T; fromCache: boolean; stale: boolean }> {
    const staleTimeMs = options.staleTimeMs ?? 60_000;
    const genAtStart = options.currentGeneration?.() ?? options.generation ?? 0;

    const existing = this.get<T>(key);
    const fresh = existing ? this.isFresh(existing) : false;

    if (existing && fresh && !options.force) {
      return { data: existing.data, fromCache: true, stale: false };
    }

    if (existing && options.revalidate !== false && !options.force) {
      void this.runFetch(key, fetcher, staleTimeMs, genAtStart, options);
      return {
        data: existing.data,
        fromCache: true,
        stale: !fresh,
      };
    }

    const data = (await this.runFetch(
      key,
      fetcher,
      staleTimeMs,
      genAtStart,
      options,
    )) as T;
    return { data, fromCache: false, stale: false };
  }

  private runFetch<T>(
    key: string,
    fetcher: () => Promise<T>,
    staleTimeMs: number,
    genAtStart: number,
    options: FetchOptions,
  ) {
    const pending = this.inflight.get(key);
    if (pending) return pending;

    const promise = (async () => {
      try {
        const data = await fetcher();
        const genNow = options.currentGeneration?.() ?? options.generation ?? 0;
        if (genNow !== genAtStart) return data;
        this.set(key, data, staleTimeMs);
        return data;
      } finally {
        this.inflight.delete(key);
      }
    })();

    this.inflight.set(key, promise);
    return promise;
  }
}

export const appMemoryCache = new MemoryCache();

export function cacheGenerationForUid(uid: string | null | undefined) {
  return uid || "__anonymous__";
}