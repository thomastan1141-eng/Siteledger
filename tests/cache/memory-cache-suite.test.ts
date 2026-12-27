import { describe, expect, it, vi } from "vitest";
import { MemoryCache } from "@/lib/cache/memory-cache";
import {
  peekCalendarRangeCache,
  setCalendarRangeCache,
  clearCalendarCacheForUid,
} from "@/lib/cache/calendar-memory-cache";
import {
  files3dScopeKey,
  peekFiles3dSession,
  setFiles3dSession,
  clearFiles3dForUid,
} from "@/lib/cache/files-3d-session";
import { bumpCacheGeneration, clearAllUserCaches } from "@/lib/cache/invalidation";
import type { Project } from "@/lib/types";

describe("CACHE-TEST-001..008 memory cache suite", () => {
  it("CACHE-TEST-001 miss then stores", async () => {
    const cache = new MemoryCache(50);
    let calls = 0;
    const r = await cache.fetch("k", async () => {
      calls += 1;
      return 42;
    });
    expect(r.fromCache).toBe(false);
    expect(calls).toBe(1);
    expect(cache.peekFresh<number>("k")).toBe(42);
  });

  it("CACHE-TEST-002 fresh hit skips fetcher", async () => {
    const cache = new MemoryCache(50);
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return "x";
    };
    await cache.fetch("k", fetcher, { staleTimeMs: 60_000 });
    const hit = await cache.fetch("k", fetcher, { staleTimeMs: 60_000 });
    expect(hit.fromCache).toBe(true);
    expect(calls).toBe(1);
  });

  it("CACHE-TEST-003 stale returns data and revalidates in background", async () => {
    vi.useFakeTimers();
    const cache = new MemoryCache(50);
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return calls;
    };
    await cache.fetch("k", fetcher, { staleTimeMs: 1_000, revalidate: true });
    vi.advanceTimersByTime(2_000);
    const hit = await cache.fetch("k", fetcher, {
      staleTimeMs: 1_000,
      revalidate: true,
    });
    expect(hit.fromCache).toBe(true);
    expect(hit.data).toBe(1);
    await vi.runAllTimersAsync();
    expect(cache.peekFresh<number>("k")).toBe(2);
    vi.useRealTimers();
  });

  it("CACHE-TEST-004 inflight deduplication", async () => {
    const cache = new MemoryCache(50);
    let calls = 0;
    const fetcher = () =>
      new Promise<number>((resolve) => {
        calls += 1;
        setTimeout(() => resolve(7), 20);
      });
    const [a, b] = await Promise.all([
      cache.fetch("k", fetcher),
      cache.fetch("k", fetcher),
    ]);
    expect(a.data).toBe(7);
    expect(b.data).toBe(7);
    expect(calls).toBe(1);
  });

  it("CACHE-TEST-005 invalidation refetches", async () => {
    const cache = new MemoryCache(50);
    let v = 1;
    await cache.fetch("k", async () => v, { staleTimeMs: 60_000 });
    cache.invalidate("k");
    v = 2;
    const r = await cache.fetch("k", async () => v, { staleTimeMs: 60_000 });
    expect(r.data).toBe(2);
  });

  it("CACHE-TEST-006 generation mismatch does not overwrite", async () => {
    const cache = new MemoryCache(50);
    let gen = 1;
    const slow = cache.fetch(
      "k",
      () =>
        new Promise<string>((resolve) => {
          setTimeout(() => resolve("old"), 30);
        }),
      { staleTimeMs: 60_000, currentGeneration: () => gen },
    );
    gen = 2;
    await slow;
    expect(cache.peekFresh("k")).toBeUndefined();
  });

  it("CACHE-TEST-007 logout clears scoped caches", () => {
    const scope = "u1|ws|p1|s";
    setCalendarRangeCache(scope, {
      plans: [],
      startDate: "2024-01-01",
      endDate: "2024-12-31",
      monthKeys: ["2024-01"],
    });
    clearCalendarCacheForUid("u1");
    expect(peekCalendarRangeCache(scope, "2024-01-01", "2024-12-31")).toBeUndefined();
    bumpCacheGeneration();
    clearAllUserCaches("u1");
    clearFiles3dForUid("u1");
  });

  it("CACHE-TEST-008 admin vs client 3D scope isolation", () => {
    const uid = "user-a";
    const project = {
      id: "proj1",
      workspaceId: "ws",
      companyId: "ws",
      folders3d: [],
      images3d: [],
    } as unknown as Project;
    setFiles3dSession(uid, "proj1", false, project, "f1");
    setFiles3dSession(uid, "proj1", true, project, "f2");
    expect(
      peekFiles3dSession(uid, "proj1", false)?.entry.currentFolderId,
    ).toBe("f1");
    expect(
      peekFiles3dSession(uid, "proj1", true)?.entry.currentFolderId,
    ).toBe("f2");
    expect(files3dScopeKey(uid, "proj1", false)).not.toBe(
      files3dScopeKey(uid, "proj1", true),
    );
  });
});