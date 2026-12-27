import { getBlob, ref } from "firebase/storage";
import { getFirebaseStorage } from "@/lib/firebase";
import {
  clearBlobInflight,
  getBlobInflight,
  getCachedBlobUrl,
  setBlobInflight,
  setCachedBlobUrl,
} from "@/lib/media/blob-cache";
import type { PurchaseItem, PurchasePhoto } from "@/lib/types";

const MAX_CONCURRENCY = 4;

export function resolveCoverPhoto(item: PurchaseItem): PurchasePhoto | null {
  if (!item.photos?.length) return null;
  return (
    item.photos.find((p) => p.url && p.url === item.coverImageUrl) ||
    item.photos[0] ||
    null
  );
}

async function blobFromStoragePath(path: string): Promise<Blob> {
  const cached = getCachedBlobUrl(path);
  if (cached) {
    const res = await fetch(cached);
    return res.blob();
  }
  const inflight = getBlobInflight(path);
  if (inflight) {
    const url = await inflight;
    const res = await fetch(url);
    return res.blob();
  }
  const request = getBlob(ref(getFirebaseStorage(), path)).then((blob) => {
    const objectUrl = URL.createObjectURL(blob);
    setCachedBlobUrl(path, objectUrl, blob.size);
    return blob;
  });
  setBlobInflight(
    path,
    request.then((blob) => {
      const objectUrl = URL.createObjectURL(blob);
      return objectUrl;
    }),
  );
  try {
    return await request;
  } finally {
    clearBlobInflight(path);
  }
}

async function blobFromHttpUrl(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

export async function loadCoverImageBytes(
  item: PurchaseItem,
  options?: { preferHighRes?: boolean },
): Promise<Uint8Array | null> {
  const cover = resolveCoverPhoto(item);
  const preferHighRes = options?.preferHighRes === true;
  const paths: string[] = [];
  if (cover?.storagePath && cover.storagePath !== "demo") {
    if (preferHighRes) {
      paths.push(cover.storagePath);
      if (cover.thumbnailPath) paths.push(cover.thumbnailPath);
    } else {
      if (cover.thumbnailPath) paths.push(cover.thumbnailPath);
      paths.push(cover.storagePath);
    }
  }
  for (const path of paths) {
    try {
      const blob = await blobFromStoragePath(path);
      return new Uint8Array(await blob.arrayBuffer());
    } catch {
      /* try next */
    }
  }
  const url = cover?.url || item.coverImageUrl;
  if (url) {
    try {
      const blob = await blobFromHttpUrl(url);
      return new Uint8Array(await blob.arrayBuffer());
    } catch {
      return null;
    }
  }
  return null;
}

export type CoverLoadResult = {
  serial: number;
  itemId: string;
  bytes: Uint8Array | null;
};

export async function loadAllCoverImages(
  items: PurchaseItem[],
  startSerial = 1,
): Promise<CoverLoadResult[]> {
  const results: CoverLoadResult[] = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const i = cursor;
      cursor += 1;
      const item = items[i]!;
      try {
        const bytes = await loadCoverImageBytes(item, { preferHighRes: true });
        results[i] = {
          serial: startSerial + i,
          itemId: item.id,
          bytes,
        };
      } catch {
        results[i] = {
          serial: startSerial + i,
          itemId: item.id,
          bytes: null,
        };
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(MAX_CONCURRENCY, items.length) },
    () => worker(),
  );
  await Promise.all(workers);
  return results;
}