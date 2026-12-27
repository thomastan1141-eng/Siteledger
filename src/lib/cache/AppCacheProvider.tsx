"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from "react";
import { useAuth } from "@/lib/auth-context";
import { appMemoryCache, type FetchOptions } from "./memory-cache";
import { getCacheGeneration } from "./invalidation";
import { shouldRunVisibilityRevalidate } from "./visibility-revalidate";

type AppCacheContextValue = {
  uid: string | null;
  fetchCached: <T>(
    key: string,
    fetcher: () => Promise<T>,
    options?: Omit<FetchOptions, "currentGeneration">,
  ) => Promise<{ data: T; fromCache: boolean; stale: boolean }>;
  invalidate: (key: string) => void;
  invalidateScope: (prefix: string) => void;
};

const AppCacheContext = createContext<AppCacheContextValue | null>(null);

export function AppCacheProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const uid = profile?.uid ?? null;

  const fetchCached = useCallback(
    async <T,>(
      key: string,
      fetcher: () => Promise<T>,
      options?: Omit<FetchOptions, "currentGeneration">,
    ) => {
      const scopedKey = uid ? `uid:${uid}:${key}` : `uid:__anonymous__:${key}`;
      return appMemoryCache.fetch(scopedKey, fetcher, {
        ...options,
        currentGeneration: getCacheGeneration,
      });
    },
    [uid],
  );

  const invalidate = useCallback(
    (key: string) => {
      if (!uid) return;
      appMemoryCache.invalidate(`uid:${uid}:${key}`);
    },
    [uid],
  );

  const invalidateScope = useCallback(
    (prefix: string) => {
      if (!uid) return;
      appMemoryCache.invalidateByScope(`uid:${uid}:${prefix}`);
    },
    [uid],
  );

  const value = useMemo(
    () => ({ uid, fetchCached, invalidate, invalidateScope }),
    [uid, fetchCached, invalidate, invalidateScope],
  );

  useEffect(() => {
    if (!uid) return;
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      if (!shouldRunVisibilityRevalidate()) return;
      // Stale entries revalidate on next fetchCached call — no global refetch.
    };
    window.addEventListener("focus", onVis);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("focus", onVis);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [uid]);

  return (
    <AppCacheContext.Provider value={value}>{children}</AppCacheContext.Provider>
  );
}

export function useAppCache() {
  const ctx = useContext(AppCacheContext);
  if (!ctx) {
    throw new Error("useAppCache must be used within AppCacheProvider");
  }
  return ctx;
}