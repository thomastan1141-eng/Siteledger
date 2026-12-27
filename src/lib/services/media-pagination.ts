/**
 * Cursor pagination for project media (photos + videos mixed).
 * Never loads Storage blobs — only Firestore docs for the requested page
 * (and lightweight cursor-resolution docs when jumping).
 *
 * Scoped by the caller's projectId + workspaceId — no hardcoded projects.
 */
import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type Query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { getFirebaseDb } from "@/lib/firebase";
import { AUTH_BYPASS, DEMO_MEDIA } from "@/lib/demo";
import { mediaPath, requireTenantId } from "@/lib/paths";
import { parseISO } from "date-fns";
import {
  singaporeDateKey,
  singaporeUploadDayBoundsIso,
} from "@/lib/utils";
import type { MediaItem, MediaType, MediaVisibility } from "@/lib/types";

export const MEDIA_PAGE_SIZE = 40;
/** Media library upload-day slices (Journal stays on MEDIA_PAGE_SIZE). */
export const MEDIA_LIBRARY_DAY_PAGE_SIZE = 50;
/** Distinct upload dates shown per Media Library dates page. */
export const MEDIA_LIBRARY_DATES_PAGE_SIZE = 10;

export type MediaSurface = "Media" | "Journal";

export type MediaPageFilters = {
  projectId: string;
  workspaceId: string;
  /** CLIENT Journey/Media: clientVisible + active only. */
  clientOnly?: boolean;
  type?: MediaType;
  /** Staff library visibility chip (not used for CLIENT). */
  visibility?: MediaVisibility;
};

export type MediaPageResult = {
  items: MediaItem[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  /** Last Firestore doc on this page — for Next cursor. */
  endCursor: QueryDocumentSnapshot | null;
};

type CacheEntry = {
  items: MediaItem[];
  endCursor: QueryDocumentSnapshot | null;
  totalCount: number;
  totalPages: number;
  fetchedAt: number;
};

/** LRU of the latest 3 visited pages; keys include projectId + surface + page. */
const pageCache = new Map<string, CacheEntry>();
const pageCacheOrder: string[] = [];
const MAX_CACHED_PAGES = 20;

/** Public cache key builder — also used by unit tests for A/B isolation. */
export function makeMediaPageCacheKey(
  surface: MediaSurface,
  filters: MediaPageFilters,
  page: number,
) {
  return [
    filters.projectId,
    surface,
    filters.clientOnly ? "client" : "staff",
    filters.type || "all",
    filters.visibility || "any",
    String(page),
  ].join("|");
}

function cacheKey(
  surface: MediaSurface,
  filters: MediaPageFilters,
  page: number,
) {
  return makeMediaPageCacheKey(surface, filters, page);
}

function cacheGet(key: string): CacheEntry | undefined {
  return pageCache.get(key);
}

function cacheSet(key: string, entry: CacheEntry) {
  if (pageCache.has(key)) {
    const idx = pageCacheOrder.indexOf(key);
    if (idx >= 0) pageCacheOrder.splice(idx, 1);
  }
  pageCache.set(key, entry);
  pageCacheOrder.push(key);
  while (pageCacheOrder.length > MAX_CACHED_PAGES) {
    const oldest = pageCacheOrder.shift();
    if (oldest) pageCache.delete(oldest);
  }
}

/** Drop cached pages for a project/surface (e.g. after upload/delete). */
export function invalidateMediaPageCache(
  projectId: string,
  surface?: MediaSurface,
) {
  const prefix = surface ? `${projectId}|${surface}|` : `${projectId}|`;
  for (const key of [...pageCache.keys()]) {
    if (key.startsWith(prefix)) {
      pageCache.delete(key);
      const idx = pageCacheOrder.indexOf(key);
      if (idx >= 0) pageCacheOrder.splice(idx, 1);
    }
  }
}

type DaySliceCacheEntry = {
  items: MediaItem[];
  endCursor: QueryDocumentSnapshot | null;
  hasNextPage: boolean;
  fetchedAt: number;
};

const daySliceCache = new Map<string, DaySliceCacheEntry>();
const daySliceCacheOrder: string[] = [];
const MAX_CACHED_DAY_SLICES = 12;

export function makeMediaDayCacheKey(
  userId: string,
  filters: MediaPageFilters,
  uploadDateKey: string,
  /** Document id we start after, or __first__ for the first slice. */
  cursorToken: string,
) {
  return [
    userId,
    requireTenantId(filters.workspaceId),
    filters.projectId,
    uploadDateKey,
    filters.clientOnly ? "client" : "staff",
    filters.type || "all",
    filters.visibility || "any",
    cursorToken,
  ].join("|");
}

function dayCacheGet(key: string): DaySliceCacheEntry | undefined {
  return daySliceCache.get(key);
}

function dayCacheSet(key: string, entry: DaySliceCacheEntry) {
  if (daySliceCache.has(key)) {
    const idx = daySliceCacheOrder.indexOf(key);
    if (idx >= 0) daySliceCacheOrder.splice(idx, 1);
  }
  daySliceCache.set(key, entry);
  daySliceCacheOrder.push(key);
  while (daySliceCacheOrder.length > MAX_CACHED_DAY_SLICES) {
    const oldest = daySliceCacheOrder.shift();
    if (oldest) daySliceCache.delete(oldest);
  }
}

/** Drop upload-day slice cache for a project (all users). */
export function invalidateMediaDayPageCache(projectId: string) {
  for (const key of [...daySliceCache.keys()]) {
    const parts = key.split("|");
    if (parts[2] === projectId) {
      daySliceCache.delete(key);
      const idx = daySliceCacheOrder.indexOf(key);
      if (idx >= 0) daySliceCacheOrder.splice(idx, 1);
    }
  }
}

/** Clear all upload-day caches for one signed-in user (logout / access revoked). */
export function invalidateMediaDayPageCacheForUser(userId: string) {
  const prefix = `${userId}|`;
  for (const key of [...daySliceCache.keys()]) {
    if (key.startsWith(prefix)) {
      daySliceCache.delete(key);
      const idx = daySliceCacheOrder.indexOf(key);
      if (idx >= 0) daySliceCacheOrder.splice(idx, 1);
    }
  }
  clearDateListCacheForUser(userId);
}

type DateListPageCacheEntry = {
  dateKeys: string[];
  hasNextPage: boolean;
  nextPageBeforeExclusive: string | null;
  fetchedAt: number;
};

const dateListPageCache = new Map<string, DateListPageCacheEntry>();
const dateListPageCacheOrder: string[] = [];
const MAX_CACHED_DATE_LIST_PAGES = 10;

export function makeMediaDatesPageCacheKey(
  userId: string,
  filters: MediaPageFilters,
  pageIndex: number,
) {
  return [
    userId,
    requireTenantId(filters.workspaceId),
    filters.projectId,
    filters.clientOnly ? "client" : "staff",
    filters.type || "all",
    filters.visibility || "any",
    String(pageIndex),
  ].join("|");
}

function dateListCacheGet(key: string) {
  return dateListPageCache.get(key);
}

function dateListCacheSet(key: string, entry: DateListPageCacheEntry) {
  if (dateListPageCache.has(key)) {
    const idx = dateListPageCacheOrder.indexOf(key);
    if (idx >= 0) dateListPageCacheOrder.splice(idx, 1);
  }
  dateListPageCache.set(key, entry);
  dateListPageCacheOrder.push(key);
  while (dateListPageCacheOrder.length > MAX_CACHED_DATE_LIST_PAGES) {
    const oldest = dateListPageCacheOrder.shift();
    if (oldest) dateListPageCache.delete(oldest);
  }
}

function clearDateListCacheForProject(projectId: string) {
  for (const key of [...dateListPageCache.keys()]) {
    const parts = key.split("|");
    if (parts[2] === projectId) {
      dateListPageCache.delete(key);
      const idx = dateListPageCacheOrder.indexOf(key);
      if (idx >= 0) dateListPageCacheOrder.splice(idx, 1);
    }
  }
}

function clearDateListCacheForUser(userId: string) {
  const prefix = `${userId}|`;
  for (const key of [...dateListPageCache.keys()]) {
    if (key.startsWith(prefix)) {
      dateListPageCache.delete(key);
      const idx = dateListPageCacheOrder.indexOf(key);
      if (idx >= 0) dateListPageCacheOrder.splice(idx, 1);
    }
  }
}

export function invalidateMediaLibraryCaches(projectId: string) {
  invalidateMediaPageCache(projectId, "Media");
  invalidateMediaDayPageCache(projectId);
  clearDateListCacheForProject(projectId);
}

/** @internal — vitest only */
export function __mediaPageCacheStatsForTests() {
  return {
    size: pageCache.size,
    keys: [...pageCacheOrder],
    max: MAX_CACHED_PAGES,
  };
}

/** @internal — vitest only */
export function __seedMediaPageCacheForTests(
  key: string,
  items: MediaItem[] = [],
) {
  cacheSet(key, {
    items,
    endCursor: null,
    totalCount: items.length,
    totalPages: 1,
    fetchedAt: Date.now(),
  });
}

/** @internal — vitest only */
export function __clearMediaPageCacheForTests() {
  pageCache.clear();
  pageCacheOrder.length = 0;
  daySliceCache.clear();
  daySliceCacheOrder.length = 0;
  dateListPageCache.clear();
  dateListPageCacheOrder.length = 0;
}

function uploadDateKeyFromCreatedAt(iso: string): string {
  const d = parseISO(iso);
  if (Number.isNaN(d.getTime())) return singaporeDateKey();
  return singaporeDateKey(d);
}

async function fetchLatestMatchingMediaDoc(
  filters: MediaPageFilters,
  beforeExclusive: string | null,
): Promise<QueryDocumentSnapshot | null> {
  const ws = requireTenantId(filters.workspaceId);
  const constraints: QueryConstraint[] = [...buildConstraints(filters)];
  if (beforeExclusive) {
    constraints.push(where("createdAt", "<", beforeExclusive));
  }
  constraints.push(limit(1));
  const snap = await getDocs(
    query(
      collection(getFirebaseDb(), mediaPath(filters.projectId, ws)),
      ...constraints,
    ),
  );
  if (snap.empty) return null;
  return snap.docs[0]!;
}

export type MediaUploadDatesPageResult = {
  dateKeys: string[];
  hasNextPage: boolean;
  /** Pass as beforeExclusive when loading the next dates page. */
  nextPageBeforeExclusive: string | null;
};

function demoLatestDoc(
  filters: MediaPageFilters,
  beforeExclusive: string | null,
): MediaItem | null {
  let items = DEMO_MEDIA.filter((m) => m.projectId === filters.projectId);
  if (filters.clientOnly) {
    items = items.filter(
      (m) =>
        m.clientVisible === true ||
        m.visibility === "client_visible" ||
        m.visibility === "handover",
    );
  }
  if (filters.type) items = items.filter((m) => m.type === filters.type);
  if (filters.visibility) {
    items = items.filter((m) => m.visibility === filters.visibility);
  }
  items = items
    .filter((m) => !beforeExclusive || m.createdAt < beforeExclusive)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return items[0] ?? null;
}

function demoDiscoverUploadDatesPage(
  filters: MediaPageFilters,
  beforeExclusive: string | null,
  onDateDiscovered?: (dateKey: string) => void,
): MediaUploadDatesPageResult {
  const dateKeys: string[] = [];
  let before = beforeExclusive;
  for (let i = 0; i < MEDIA_LIBRARY_DATES_PAGE_SIZE; i += 1) {
    const item = demoLatestDoc(filters, before);
    if (!item) break;
    const key = uploadDateKeyFromCreatedAt(item.createdAt);
    dateKeys.push(key);
    onDateDiscovered?.(key);
    before = singaporeUploadDayBoundsIso(key).startIso;
  }
  let hasNextPage = false;
  let nextPageBeforeExclusive: string | null = null;
  if (dateKeys.length === MEDIA_LIBRARY_DATES_PAGE_SIZE) {
    const oldest = dateKeys[dateKeys.length - 1]!;
    nextPageBeforeExclusive = singaporeUploadDayBoundsIso(oldest).startIso;
    hasNextPage = demoLatestDoc(filters, nextPageBeforeExclusive) !== null;
  }
  return { dateKeys, hasNextPage, nextPageBeforeExclusive };
}

/**
 * Discover up to 10 distinct Singapore upload dates (from createdAt), newest first.
 * Each step: latest media with createdAt &lt; previous day start (after first hit).
 */
export async function discoverMediaUploadDatesPage(
  userId: string,
  filters: MediaPageFilters,
  options: {
    pageIndex: number;
    /** Start strictly before this instant; null = from latest media. */
    beforeExclusive?: string | null;
    onDateDiscovered?: (dateKey: string) => void;
    bypassCache?: boolean;
  },
): Promise<MediaUploadDatesPageResult> {
  const pageIndex = Math.max(0, options.pageIndex);
  const cacheKey = makeMediaDatesPageCacheKey(userId, filters, pageIndex);

  if (!options.bypassCache) {
    const hit = dateListCacheGet(cacheKey);
    if (hit) {
      return {
        dateKeys: hit.dateKeys,
        hasNextPage: hit.hasNextPage,
        nextPageBeforeExclusive: hit.nextPageBeforeExclusive,
      };
    }
  }

  if (AUTH_BYPASS) {
    const demo = demoDiscoverUploadDatesPage(
      filters,
      options.beforeExclusive ?? null,
      options.onDateDiscovered,
    );
    dateListCacheSet(cacheKey, { ...demo, fetchedAt: Date.now() });
    return demo;
  }

  const dateKeys: string[] = [];
  let before = options.beforeExclusive ?? null;

  for (let i = 0; i < MEDIA_LIBRARY_DATES_PAGE_SIZE; i += 1) {
    const doc = await fetchLatestMatchingMediaDoc(filters, before);
    if (!doc) break;
    const data = doc.data() as Omit<MediaItem, "id">;
    const key = uploadDateKeyFromCreatedAt(data.createdAt);
    dateKeys.push(key);
    options.onDateDiscovered?.(key);
    before = singaporeUploadDayBoundsIso(key).startIso;
  }

  let hasNextPage = false;
  let nextPageBeforeExclusive: string | null = null;
  if (dateKeys.length === MEDIA_LIBRARY_DATES_PAGE_SIZE) {
    const oldest = dateKeys[dateKeys.length - 1]!;
    nextPageBeforeExclusive = singaporeUploadDayBoundsIso(oldest).startIso;
    const probe = await fetchLatestMatchingMediaDoc(
      filters,
      nextPageBeforeExclusive,
    );
    hasNextPage = probe !== null;
  }

  const result: MediaUploadDatesPageResult = {
    dateKeys,
    hasNextPage,
    nextPageBeforeExclusive,
  };
  dateListCacheSet(cacheKey, { ...result, fetchedAt: Date.now() });
  return result;
}

function mapDocs(docs: QueryDocumentSnapshot[]): MediaItem[] {
  return docs.map(
    (d) =>
      ({ id: d.id, ...(d.data() as Omit<MediaItem, "id">) }) as MediaItem,
  );
}

function buildConstraints(filters: MediaPageFilters): QueryConstraint[] {
  const constraints: QueryConstraint[] = [];
  if (filters.clientOnly) {
    constraints.push(where("clientVisible", "==", true));
  }
  constraints.push(where("mediaLifecycle", "==", "active"));
  if (filters.type) {
    constraints.push(where("type", "==", filters.type));
  }
  if (filters.visibility && !filters.clientOnly) {
    constraints.push(where("visibility", "==", filters.visibility));
  }
  constraints.push(orderBy("createdAt", "desc"));
  return constraints;
}

function countQuery(filters: MediaPageFilters): Query {
  const ws = requireTenantId(filters.workspaceId);
  const constraints: QueryConstraint[] = [];
  if (filters.clientOnly) {
    constraints.push(where("clientVisible", "==", true));
  }
  constraints.push(where("mediaLifecycle", "==", "active"));
  if (filters.type) {
    constraints.push(where("type", "==", filters.type));
  }
  if (filters.visibility && !filters.clientOnly) {
    constraints.push(where("visibility", "==", filters.visibility));
  }
  return query(
    collection(getFirebaseDb(), mediaPath(filters.projectId, ws)),
    ...constraints,
  );
}

function demoPage(
  filters: MediaPageFilters,
  page: number,
): MediaPageResult {
  let items = DEMO_MEDIA.filter((m) => m.projectId === filters.projectId);
  if (filters.clientOnly) {
    items = items.filter(
      (m) =>
        m.clientVisible === true ||
        m.visibility === "client_visible" ||
        m.visibility === "handover",
    );
  }
  if (filters.type) items = items.filter((m) => m.type === filters.type);
  if (filters.visibility) {
    items = items.filter((m) => m.visibility === filters.visibility);
  }
  items = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const totalCount = items.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / MEDIA_PAGE_SIZE) || 1);
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * MEDIA_PAGE_SIZE;
  const slice = items.slice(start, start + MEDIA_PAGE_SIZE);
  return {
    items: slice,
    page: safePage,
    pageSize: MEDIA_PAGE_SIZE,
    totalCount,
    totalPages: totalCount === 0 ? 1 : totalPages,
    endCursor: null,
  };
}

/**
 * Resolve the document that ends page (targetPage - 1), without rendering
 * images. Uses nearest cached endCursor when possible; otherwise a single
 * Firestore read of up to (targetPage-1)*PAGE_SIZE doc snapshots.
 */
async function resolveStartAfter(
  filters: MediaPageFilters,
  surface: MediaSurface,
  targetPage: number,
): Promise<QueryDocumentSnapshot | null> {
  if (targetPage <= 1) return null;

  // Prefer nearest cached page strictly before target.
  let bestPage = 0;
  let bestCursor: QueryDocumentSnapshot | null = null;
  for (let p = targetPage - 1; p >= 1; p -= 1) {
    const hit = cacheGet(cacheKey(surface, filters, p));
    if (hit?.endCursor) {
      bestPage = p;
      bestCursor = hit.endCursor;
      break;
    }
  }
  if (bestCursor && bestPage === targetPage - 1) return bestCursor;

  const skipFrom = bestPage; // pages already accounted for via cursor
  const docsToSkip = (targetPage - 1 - skipFrom) * MEDIA_PAGE_SIZE;
  if (docsToSkip <= 0) return bestCursor;

  const constraints: QueryConstraint[] = [...buildConstraints(filters)];
  if (bestCursor) constraints.push(startAfter(bestCursor));
  constraints.push(limit(docsToSkip));
  const ws = requireTenantId(filters.workspaceId);
  const snap = await getDocs(
    query(
      collection(getFirebaseDb(), mediaPath(filters.projectId, ws)),
      ...constraints,
    ),
  );
  if (snap.empty) return bestCursor;
  return snap.docs[snap.docs.length - 1]!;
}

export async function countMediaPages(
  filters: MediaPageFilters,
): Promise<{ totalCount: number; totalPages: number }> {
  if (AUTH_BYPASS) {
    const demo = demoPage(filters, 1);
    return { totalCount: demo.totalCount, totalPages: demo.totalPages };
  }
  const agg = await getCountFromServer(countQuery(filters));
  const totalCount = agg.data().count;
  const totalPages =
    totalCount === 0 ? 1 : Math.ceil(totalCount / MEDIA_PAGE_SIZE);
  return { totalCount, totalPages };
}

/**
 * Fetch one media page (max 40 mixed photo/video docs). Does not touch Storage.
 */
export async function listMediaPage(
  filters: MediaPageFilters,
  options: {
    surface: MediaSurface;
    page: number;
    /** When true, skip cache read (still writes cache). */
    bypassCache?: boolean;
  },
): Promise<MediaPageResult> {
  const page = Math.max(1, Math.floor(options.page) || 1);
  const key = cacheKey(options.surface, filters, page);

  if (!options.bypassCache) {
    const hit = cacheGet(key);
    if (hit) {
      return {
        items: hit.items,
        page,
        pageSize: MEDIA_PAGE_SIZE,
        totalCount: hit.totalCount,
        totalPages: hit.totalPages,
        endCursor: hit.endCursor,
      };
    }
  }

  if (AUTH_BYPASS) {
    const demo = demoPage(filters, page);
    cacheSet(key, {
      items: demo.items,
      endCursor: null,
      totalCount: demo.totalCount,
      totalPages: demo.totalPages,
      fetchedAt: Date.now(),
    });
    return demo;
  }

  const { totalCount, totalPages } = await countMediaPages(filters);
  const safePage = Math.min(page, totalPages);

  if (totalCount === 0) {
    const empty: MediaPageResult = {
      items: [],
      page: 1,
      pageSize: MEDIA_PAGE_SIZE,
      totalCount: 0,
      totalPages: 1,
      endCursor: null,
    };
    cacheSet(cacheKey(options.surface, filters, 1), {
      items: [],
      endCursor: null,
      totalCount: 0,
      totalPages: 1,
      fetchedAt: Date.now(),
    });
    return empty;
  }

  // If requested page was clamped, try cache for safe page.
  if (safePage !== page) {
    const clampedKey = cacheKey(options.surface, filters, safePage);
    const hit = cacheGet(clampedKey);
    if (hit && !options.bypassCache) {
      return {
        items: hit.items,
        page: safePage,
        pageSize: MEDIA_PAGE_SIZE,
        totalCount: hit.totalCount,
        totalPages: hit.totalPages,
        endCursor: hit.endCursor,
      };
    }
  }

  const startAfterDoc = await resolveStartAfter(
    filters,
    options.surface,
    safePage,
  );
  const pageConstraints: QueryConstraint[] = [...buildConstraints(filters)];
  if (startAfterDoc) pageConstraints.push(startAfter(startAfterDoc));
  pageConstraints.push(limit(MEDIA_PAGE_SIZE));

  const snap = await getDocs(
    query(
      collection(
        getFirebaseDb(),
        mediaPath(filters.projectId, requireTenantId(filters.workspaceId)),
      ),
      ...pageConstraints,
    ),
  );

  const items = mapDocs(snap.docs);
  const endCursor = snap.docs.length ? snap.docs[snap.docs.length - 1]! : null;
  const result: MediaPageResult = {
    items,
    page: safePage,
    pageSize: MEDIA_PAGE_SIZE,
    totalCount,
    totalPages,
    endCursor,
  };
  cacheSet(cacheKey(options.surface, filters, safePage), {
    items,
    endCursor,
    totalCount,
    totalPages,
    fetchedAt: Date.now(),
  });
  return result;
}

/** Latest N media docs for overview strips — not a full project load. */
export async function listLatestMedia(
  filters: MediaPageFilters,
  take: number,
): Promise<MediaItem[]> {
  if (AUTH_BYPASS) {
    return demoPage(filters, 1).items.slice(0, take);
  }
  const ws = requireTenantId(filters.workspaceId);
  const snap = await getDocs(
    query(
      collection(getFirebaseDb(), mediaPath(filters.projectId, ws)),
      ...buildConstraints(filters),
      limit(Math.max(1, take)),
    ),
  );
  return mapDocs(snap.docs);
}

function buildUploadDayConstraints(
  filters: MediaPageFilters,
  uploadDateKey: string,
): QueryConstraint[] {
  const { startIso, endExclusiveIso } = singaporeUploadDayBoundsIso(uploadDateKey);
  const constraints: QueryConstraint[] = [];
  if (filters.clientOnly) {
    constraints.push(where("clientVisible", "==", true));
  }
  constraints.push(where("mediaLifecycle", "==", "active"));
  constraints.push(where("createdAt", ">=", startIso));
  constraints.push(where("createdAt", "<", endExclusiveIso));
  if (filters.type) {
    constraints.push(where("type", "==", filters.type));
  }
  if (filters.visibility && !filters.clientOnly) {
    constraints.push(where("visibility", "==", filters.visibility));
  }
  constraints.push(orderBy("createdAt", "desc"));
  return constraints;
}

function demoUploadDaySlice(
  filters: MediaPageFilters,
  uploadDateKey: string,
  startAfterDoc: QueryDocumentSnapshot | null,
): MediaUploadDaySliceResult {
  const { startIso, endExclusiveIso } = singaporeUploadDayBoundsIso(uploadDateKey);
  let items = DEMO_MEDIA.filter((m) => m.projectId === filters.projectId);
  if (filters.clientOnly) {
    items = items.filter(
      (m) =>
        m.clientVisible === true ||
        m.visibility === "client_visible" ||
        m.visibility === "handover",
    );
  }
  if (filters.type) items = items.filter((m) => m.type === filters.type);
  if (filters.visibility) {
    items = items.filter((m) => m.visibility === filters.visibility);
  }
  items = items
    .filter((m) => {
      const t = m.createdAt;
      return t >= startIso && t < endExclusiveIso;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  let start = 0;
  if (startAfterDoc) {
    const afterId = startAfterDoc.id;
    const idx = items.findIndex((m) => m.id === afterId);
    start = idx >= 0 ? idx + 1 : items.length;
  }
  const slice = items.slice(start, start + MEDIA_LIBRARY_DAY_PAGE_SIZE);
  return {
    items: slice,
    endCursor: null,
    hasNextPage: slice.length === MEDIA_LIBRARY_DAY_PAGE_SIZE,
  };
}

export type MediaUploadDaySliceResult = {
  items: MediaItem[];
  endCursor: QueryDocumentSnapshot | null;
  hasNextPage: boolean;
};

/**
 * One cursor page for a single Singapore upload day (createdAt bounds).
 * No getCountFromServer — hasNextPage when a full page (50) is returned.
 */
export async function listMediaUploadDaySlice(
  userId: string,
  filters: MediaPageFilters,
  uploadDateKey: string,
  startAfterDoc: QueryDocumentSnapshot | null,
  options?: { bypassCache?: boolean },
): Promise<MediaUploadDaySliceResult> {
  const cursorToken = startAfterDoc?.id ?? "__first__";
  const key = makeMediaDayCacheKey(userId, filters, uploadDateKey, cursorToken);

  if (!options?.bypassCache) {
    const hit = dayCacheGet(key);
    if (hit) {
      return {
        items: hit.items,
        endCursor: hit.endCursor,
        hasNextPage: hit.hasNextPage,
      };
    }
  }

  if (AUTH_BYPASS) {
    const demo = demoUploadDaySlice(filters, uploadDateKey, startAfterDoc);
    dayCacheSet(key, { ...demo, fetchedAt: Date.now() });
    return demo;
  }

  const ws = requireTenantId(filters.workspaceId);
  const constraints: QueryConstraint[] = [...buildUploadDayConstraints(filters, uploadDateKey)];
  if (startAfterDoc) constraints.push(startAfter(startAfterDoc));
  constraints.push(limit(MEDIA_LIBRARY_DAY_PAGE_SIZE));

  const snap = await getDocs(
    query(
      collection(getFirebaseDb(), mediaPath(filters.projectId, ws)),
      ...constraints,
    ),
  );

  const items = mapDocs(snap.docs);
  const endCursor = snap.docs.length ? snap.docs[snap.docs.length - 1]! : null;
  const hasNextPage = items.length === MEDIA_LIBRARY_DAY_PAGE_SIZE;
  const result: MediaUploadDaySliceResult = { items, endCursor, hasNextPage };
  dayCacheSet(key, { ...result, fetchedAt: Date.now() });
  return result;
}
