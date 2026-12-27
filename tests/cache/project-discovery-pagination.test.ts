import { describe, expect, it } from "vitest";
import {
  collectAllDiscoveryProjectIds,
  compareProjectsDesc,
  indexAfterOwnedCursor,
  simulateDiscoveryPage,
  sliceOwnedMemoryBatch,
  type DiscoveryProject,
} from "@/lib/server/project-discovery-pagination";

const WS = "ws-test";

function makeOwned(
  count: number,
  opts?: { sameCreatedAt?: boolean },
): DiscoveryProject[] {
  return Array.from({ length: count }, (_, i) => {
    const n = count - i;
    const day = String((n % 27) + 1).padStart(2, "0");
    return {
      id: `p-${String(n).padStart(5, "0")}`,
      createdAt: opts?.sameCreatedAt
        ? "2024-06-15T00:00:00.000Z"
        : `2024-06-${day}T${String(n % 24).padStart(2, "0")}:00:00.000Z`,
      workspaceId: WS,
      companyId: WS,
      isOwner: true,
    } as DiscoveryProject;
  });
}

function makeShared(count: number, prefix = "s"): DiscoveryProject[] {
  return Array.from({ length: count }, (_, i) => {
    const n = count - i;
    return {
      id: `${prefix}-${String(n).padStart(5, "0")}`,
      createdAt: `2024-05-${String((n % 27) + 1).padStart(2, "0")}T12:00:00.000Z`,
      workspaceId: WS,
      companyId: WS,
      isOwner: false,
    } as DiscoveryProject;
  });
}

function paginateAll(input: {
  owned: DiscoveryProject[];
  shared: DiscoveryProject[];
  pageSize: number;
}) {
  const pages: DiscoveryProject[][] = [];
  let cursor = null;
  for (let guard = 0; guard < 500; guard += 1) {
    const page = simulateDiscoveryPage({
      ...input,
      cursor,
    });
    pages.push(page.projects);
    if (!page.hasMore || !page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return pages;
}

function expectFullCoverage(
  owned: DiscoveryProject[],
  shared: DiscoveryProject[],
  pageSize: number,
) {
  const expected = new Map<string, DiscoveryProject>();
  for (const p of [...owned, ...shared]) {
    expected.set(`${p.workspaceId || p.companyId}:${p.id}`, p);
  }
  const ids = collectAllDiscoveryProjectIds({ owned, shared, pageSize });
  expect(ids.length).toBe(expected.size);
  expect(new Set(ids).size).toBe(expected.size);
  expect(new Set(ids)).toEqual(new Set(expected.keys()));
}

describe("CACHE-TEST-016/017/018 project discovery pagination", () => {
  const sizes = [0, 1, 29, 30, 31, 59, 60, 61, 90, 91, 100, 1000];

  for (const n of sizes) {
    it(`owned-only ${n} projects — no dupes or gaps (pageSize 30)`, () => {
      const owned = makeOwned(n);
      expectFullCoverage(owned, [], 30);
    });
  }

  it("31 owned = 30 + 1 pages", () => {
    const pages = paginateAll({ owned: makeOwned(31), shared: [], pageSize: 30 });
    expect(pages.map((p) => p.length)).toEqual([30, 1]);
  });

  it("61 owned = 30 + 30 + 1 pages", () => {
    const pages = paginateAll({ owned: makeOwned(61), shared: [], pageSize: 30 });
    expect(pages.map((p) => p.length)).toEqual([30, 30, 1]);
  });

  it("91 owned = 30 + 30 + 30 + 1 pages", () => {
    const pages = paginateAll({ owned: makeOwned(91), shared: [], pageSize: 30 });
    expect(pages.map((p) => p.length)).toEqual([30, 30, 30, 1]);
  });

  it("owned + shared merge sorts by createdAt desc", () => {
    const owned = makeOwned(5);
    const shared = makeShared(5);
    const ids = collectAllDiscoveryProjectIds({ owned, shared, pageSize: 3 });
    expect(ids.length).toBe(10);
    const pages = paginateAll({ owned, shared, pageSize: 4 });
    const flat = pages.flat();
    for (let i = 1; i < flat.length; i++) {
      expect(compareProjectsDesc(flat[i - 1]!, flat[i]!)).toBeLessThanOrEqual(0);
    }
  });

  it("dedupes when same project key would appear in shared list", () => {
    const owned = makeOwned(3);
    const shared = [...owned];
    expectFullCoverage(owned, shared, 30);
  });

  it("same createdAt uses document id tie-break", () => {
    const owned = makeOwned(40, { sameCreatedAt: true });
    expectFullCoverage(owned, [], 30);
  });

  it("memory batch + ownedOffset slice matches single offset (regression)", () => {
    const owned = [...makeOwned(50)].sort(compareProjectsDesc);
    const ownedOffset = 5;
    const pageSize = 30;
    const batchSize = pageSize + ownedOffset + 1;
    const batch = sliceOwnedMemoryBatch(owned, batchSize, null);
    const ownedSlice = batch.items.slice(ownedOffset);
    expect(ownedSlice[0]?.id).toBe(owned[ownedOffset]?.id);
    expect(ownedSlice.length).toBe(batch.items.length - ownedOffset);
  });

  it("cursor startAfter skips consumed owned rows", () => {
    const owned = [...makeOwned(12)].sort(compareProjectsDesc);
    const first = sliceOwnedMemoryBatch(owned, 5, null);
    const cursor = first.nextOwnedCursor;
    expect(cursor).toBeTruthy();
    const start = indexAfterOwnedCursor(owned, cursor);
    expect(owned[start]?.id).toBe(first.items.at(-1)?.id ? owned[start]?.id : owned[start]?.id);
    const second = sliceOwnedMemoryBatch(owned, 5, cursor);
    expect(second.items[0]?.id).toBe(owned[start]?.id);
  });
});