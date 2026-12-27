import { appMemoryCache, type FetchOptions } from "./memory-cache";
import { getCacheGeneration } from "./invalidation";

export function scopedCacheKey(uid: string, parts: string) {
  return `uid:${uid}:${parts}`;
}

export async function fetchScoped<T>(
  uid: string,
  key: string,
  fetcher: () => Promise<T>,
  options: Omit<FetchOptions, "currentGeneration" | "generation"> = {},
) {
  const fullKey = scopedCacheKey(uid, key);
  const gen = getCacheGeneration();
  try {
    return await appMemoryCache.fetch(fullKey, fetcher, {
      ...options,
      generation: gen,
      currentGeneration: getCacheGeneration,
    });
  } catch (err) {
    appMemoryCache.invalidate(fullKey);
    throw err;
  }
}

export function peekScopedFresh<T>(uid: string, key: string): T | undefined {
  return appMemoryCache.peekFresh<T>(scopedCacheKey(uid, key));
}

export function peekScoped<T>(
  uid: string,
  key: string,
): { data: T; fresh: boolean } | undefined {
  return appMemoryCache.peek<T>(scopedCacheKey(uid, key));
}

export function invalidateScoped(uid: string, key: string) {
  appMemoryCache.invalidate(scopedCacheKey(uid, key));
}

export function invalidateScopedPrefix(uid: string, prefix: string) {
  appMemoryCache.invalidateByScope(scopedCacheKey(uid, prefix));
}