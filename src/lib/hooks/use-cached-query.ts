"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAppCache } from "@/lib/cache/AppCacheProvider";

export function useCachedQuery<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  staleTimeMs: number,
) {
  const { fetchCached } = useAppCache();
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(Boolean(key));
  const [error, setError] = useState<unknown>(null);
  const inflight = useRef(0);

  const refresh = useCallback(
    async (force?: boolean) => {
      if (!key) return;
      const ticket = inflight.current + 1;
      inflight.current = ticket;
      if (!data) setLoading(true);
      try {
        const result = await fetchCached(key, fetcher, {
          staleTimeMs,
          force,
          revalidate: !force,
        });
        if (inflight.current !== ticket) return;
        setData(result.data);
        setError(null);
      } catch (err) {
        if (inflight.current !== ticket) return;
        setError(err);
      } finally {
        if (inflight.current === ticket) setLoading(false);
      }
    },
    [data, fetchCached, fetcher, key, staleTimeMs],
  );

  useEffect(() => {
    if (!key) {
      setData(null);
      setLoading(false);
      return;
    }
    void refresh();
  }, [key, refresh]);

  return { data, loading, error, refresh };
}