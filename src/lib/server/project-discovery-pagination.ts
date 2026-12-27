import type { Project } from "@/lib/types";

export type ProjectsPageCursor = {
  lastCreatedAt: string;
  lastId: string;
};

export type DiscoveryPageCursor = {
  owned: ProjectsPageCursor | null;
  sharedIndex: number;
  ownedOffset: number;
};

export type DiscoveryProject = Project & {
  isOwner: boolean;
};

export const PROJECT_DISCOVERY_SORT = "createdAt_desc_id_desc" as const;

export function compareProjectsDesc(
  a: Pick<Project, "id" | "createdAt">,
  b: Pick<Project, "id" | "createdAt">,
) {
  const c = String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  if (c !== 0) return c;
  return String(b.id).localeCompare(String(a.id));
}

/** First index to read after `cursor` (Firestore startAfter semantics, desc order). */
export function indexAfterOwnedCursor(
  sortedOwned: DiscoveryProject[],
  cursor: ProjectsPageCursor | null,
): number {
  if (!cursor) return 0;
  const cur = {
    id: cursor.lastId,
    createdAt: cursor.lastCreatedAt,
  };
  for (let i = 0; i < sortedOwned.length; i++) {
    const item = sortedOwned[i]!;
    const cmp = compareProjectsDesc(item, cur);
    if (cmp === 0) return i + 1;
    if (cmp < 0) return i;
  }
  return sortedOwned.length;
}

/** Memory fallback batch — mirrors `fetchOwnedProjectsPage` (cursor + batchSize, no ownedOffset). */
export function sliceOwnedMemoryBatch(
  sortedOwned: DiscoveryProject[],
  batchSize: number,
  ownedCursor: ProjectsPageCursor | null,
): {
  items: DiscoveryProject[];
  nextOwnedCursor: ProjectsPageCursor | null;
  hasMoreOwned: boolean;
} {
  const start = indexAfterOwnedCursor(sortedOwned, ownedCursor);
  const window = sortedOwned.slice(start, start + batchSize + 1);
  const hasMoreOwned = window.length > batchSize;
  const items = window.slice(0, batchSize);
  const last = items.at(-1);
  return {
    items,
    nextOwnedCursor:
      hasMoreOwned && last
        ? {
            lastCreatedAt: String(last.createdAt || ""),
            lastId: last.id,
          }
        : null,
    hasMoreOwned,
  };
}

export function mergeDiscoveryPage(
  owned: DiscoveryProject[],
  shared: DiscoveryProject[],
  sharedStartIndex: number,
  pageSize: number,
): {
  page: DiscoveryProject[];
  sharedIndex: number;
  ownedConsumed: number;
  hasMore: boolean;
} {
  let oi = 0;
  let si = sharedStartIndex;
  const page: DiscoveryProject[] = [];
  while (page.length < pageSize && (oi < owned.length || si < shared.length)) {
    const nextOwned = owned[oi];
    const nextShared = shared[si];
    if (
      nextOwned &&
      (!nextShared || compareProjectsDesc(nextOwned, nextShared) <= 0)
    ) {
      page.push(nextOwned);
      oi += 1;
    } else if (nextShared) {
      page.push(nextShared);
      si += 1;
    } else {
      break;
    }
  }
  const hasMore =
    oi < owned.length || si < shared.length;
  return {
    page,
    sharedIndex: si,
    ownedConsumed: oi,
    hasMore,
  };
}

export type DiscoverySimInput = {
  owned: DiscoveryProject[];
  shared: DiscoveryProject[];
  pageSize: number;
  cursor?: DiscoveryPageCursor | null;
  /** When true, simulates indexed owned fetch with memory fallback shape (no double offset). */
  useMemoryOwnedFetch?: boolean;
};

export function advanceDiscoveryCursor(input: {
  discoveryCursor: DiscoveryPageCursor;
  pageSize: number;
  ownedPage: {
    items: DiscoveryProject[];
    nextOwnedCursor: ProjectsPageCursor | null;
    hasMoreOwned: boolean;
  };
  merged: ReturnType<typeof mergeDiscoveryPage>;
  sharedLength: number;
}): { nextCursor: DiscoveryPageCursor | null; hasMore: boolean } {
  const { discoveryCursor, pageSize, ownedPage, merged, sharedLength } = input;

  let nextOwned = discoveryCursor.owned;
  let nextOwnedOffset =
    discoveryCursor.ownedOffset + merged.ownedConsumed;
  if (
    nextOwnedOffset >= ownedPage.items.length &&
    ownedPage.nextOwnedCursor
  ) {
    nextOwned = ownedPage.nextOwnedCursor;
    nextOwnedOffset = 0;
  }

  const hasMore =
    merged.page.length >= pageSize &&
    (nextOwnedOffset < ownedPage.items.length ||
      ownedPage.hasMoreOwned ||
      merged.sharedIndex < sharedLength);

  const nextCursor = hasMore
    ? {
        owned: nextOwned,
        sharedIndex: merged.sharedIndex,
        ownedOffset: nextOwnedOffset,
      }
    : null;

  return { nextCursor, hasMore };
}

/** Pure simulator for unit tests (owned batch via cursor + single ownedOffset skip). */
export function simulateDiscoveryPage(input: DiscoverySimInput): {
  projects: DiscoveryProject[];
  nextCursor: DiscoveryPageCursor | null;
  hasMore: boolean;
} {
  const pageSize = input.pageSize;
  const discoveryCursor: DiscoveryPageCursor = input.cursor || {
    owned: null,
    sharedIndex: 0,
    ownedOffset: 0,
  };

  const ownedSorted = [...input.owned].sort(compareProjectsDesc);
  const ownedBatchSize = pageSize + discoveryCursor.ownedOffset + 1;

  const ownedPage = sliceOwnedMemoryBatch(
    ownedSorted,
    ownedBatchSize,
    discoveryCursor.owned,
  );

  const ownedSlice = ownedPage.items.slice(discoveryCursor.ownedOffset);

  const merged = mergeDiscoveryPage(
    ownedSlice,
    input.shared,
    discoveryCursor.sharedIndex,
    pageSize,
  );

  const { nextCursor, hasMore } = advanceDiscoveryCursor({
    discoveryCursor,
    pageSize,
    ownedPage,
    merged,
    sharedLength: input.shared.length,
  });

  return { projects: merged.page, nextCursor, hasMore };
}

export function collectAllDiscoveryProjectIds(input: {
  owned: DiscoveryProject[];
  shared: DiscoveryProject[];
  pageSize: number;
}): string[] {
  const ownedKeys = new Set(
    input.owned.map((p) => `${p.workspaceId || p.companyId}:${p.id}`),
  );
  const shared = input.shared.filter(
    (p) => !ownedKeys.has(`${p.workspaceId || p.companyId}:${p.id}`),
  );
  const ids: string[] = [];
  let cursor: DiscoveryPageCursor | null = null;
  for (let guard = 0; guard < 10_000; guard += 1) {
    const page = simulateDiscoveryPage({
      owned: input.owned,
      shared,
      pageSize: input.pageSize,
      cursor,
    });
    for (const p of page.projects) {
      ids.push(`${p.workspaceId || p.companyId}:${p.id}`);
    }
    if (!page.hasMore || !page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return ids;
}