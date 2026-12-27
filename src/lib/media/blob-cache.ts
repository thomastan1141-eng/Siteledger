/** LRU budget for Storage blob / thumbnail Object URLs (session-scoped). */

export const MAX_MEDIA_CACHE_BYTES = 50 * 1024 * 1024;
export const MAX_CACHED_THUMBNAILS = 100;

type Entry = {
  path: string;
  objectUrl: string;
  bytes: number;
  lastUsed: number;
  inUse: number;
};

const blobUrlByPath = new Map<string, Entry>();
const blobInflightByPath = new Map<string, Promise<string>>();
const lruOrder: string[] = [];

function touch(path: string) {
  const idx = lruOrder.indexOf(path);
  if (idx >= 0) lruOrder.splice(idx, 1);
  lruOrder.push(path);
}

function totalBytes() {
  let sum = 0;
  for (const e of blobUrlByPath.values()) sum += e.bytes;
  return sum;
}

function evictWhileOverBudget() {
  while (
    blobUrlByPath.size > MAX_CACHED_THUMBNAILS ||
    totalBytes() > MAX_MEDIA_CACHE_BYTES
  ) {
    const victim = lruOrder.find((p) => {
      const e = blobUrlByPath.get(p);
      return e && e.inUse <= 0;
    });
    if (!victim) break;
    const entry = blobUrlByPath.get(victim);
    if (entry) {
      URL.revokeObjectURL(entry.objectUrl);
      blobUrlByPath.delete(victim);
    }
    const idx = lruOrder.indexOf(victim);
    if (idx >= 0) lruOrder.splice(idx, 1);
  }
}

export function retainBlobPath(path: string) {
  const e = blobUrlByPath.get(path);
  if (e) {
    e.inUse += 1;
    touch(path);
  }
}

export function releaseBlobPath(path: string) {
  const e = blobUrlByPath.get(path);
  if (!e) return;
  e.inUse = Math.max(0, e.inUse - 1);
}

export function getCachedBlobUrl(path: string) {
  const e = blobUrlByPath.get(path);
  if (!e) return undefined;
  touch(path);
  return e.objectUrl;
}

export function setCachedBlobUrl(path: string, objectUrl: string, bytes: number) {
  const existing = blobUrlByPath.get(path);
  if (existing) {
    existing.objectUrl = objectUrl;
    existing.bytes = bytes;
    touch(path);
    return;
  }
  blobUrlByPath.set(path, {
    path,
    objectUrl,
    bytes,
    lastUsed: Date.now(),
    inUse: 0,
  });
  touch(path);
  evictWhileOverBudget();
}

export function getBlobInflight(path: string) {
  return blobInflightByPath.get(path);
}

export function setBlobInflight(path: string, p: Promise<string>) {
  blobInflightByPath.set(path, p);
}

export function clearBlobInflight(path: string) {
  blobInflightByPath.delete(path);
}

export function clearMediaBlobCache() {
  for (const e of blobUrlByPath.values()) {
    URL.revokeObjectURL(e.objectUrl);
  }
  blobUrlByPath.clear();
  lruOrder.length = 0;
  blobInflightByPath.clear();
}