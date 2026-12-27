"use client";

import { useEffect, useState } from "react";
import { getBlob, ref } from "firebase/storage";
import { getFirebaseStorage } from "@/lib/firebase";

import {
  clearBlobInflight,
  getBlobInflight,
  getCachedBlobUrl,
  retainBlobPath,
  releaseBlobPath,
  setBlobInflight,
  setCachedBlobUrl,
} from "@/lib/media/blob-cache";

function loadBlobUrl(path: string, variant: "thumb" | "original"): Promise<string> {
  const hit = getCachedBlobUrl(path);
  if (hit) return Promise.resolve(hit);
  const pending = getBlobInflight(path);
  if (pending) return pending;
  const request = getBlob(ref(getFirebaseStorage(), path))
    .then((blob) => {
      const existing = getCachedBlobUrl(path);
      if (existing) return existing;
      const objectUrl = URL.createObjectURL(blob);
      setCachedBlobUrl(
        path,
        objectUrl,
        variant === "thumb" ? Math.min(blob.size, 512_000) : blob.size,
      );
      return objectUrl;
    })
    .finally(() => {
      clearBlobInflight(path);
    });
  setBlobInflight(path, request);
  return request;
}

/**
 * Loads a Storage object through the authenticated Firebase Web SDK getBlob().
 * variant="thumb" prefers thumbnailPath and falls back to storagePath for
 * historical records that have no thumbnail.
 *
 * fallbackUrl: optional download-token URL used only when getBlob is denied
 * (e.g. Purchase photos for CLIENT when Storage Rules deny the object read
 * but the object already carries a firebase download token). Never used as
 * the primary path for Media.
 */
export function SecureStorageImage({
  storagePath,
  thumbnailPath,
  fallbackUrl,
  variant = "original",
  alt = "",
  className,
}: {
  storagePath?: string;
  thumbnailPath?: string;
  fallbackUrl?: string;
  variant?: "thumb" | "original";
  alt?: string;
  className?: string;
}) {
  const primary =
    variant === "thumb"
      ? thumbnailPath || storagePath || ""
      : storagePath || "";
  const secondary =
    variant === "thumb" &&
    thumbnailPath &&
    storagePath &&
    thumbnailPath !== storagePath
      ? storagePath
      : "";

  const cachedPrimary = primary ? getCachedBlobUrl(primary) : undefined;
  const [url, setUrl] = useState(cachedPrimary || "");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;

    if (!primary && !fallbackUrl) {
      setFailed(true);
      setUrl("");
      return;
    }

    const immediate =
      (primary && getCachedBlobUrl(primary)) ||
      (secondary && getCachedBlobUrl(secondary)) ||
      "";
    if (immediate) {
      setFailed(false);
      setUrl(immediate);
      return;
    }

    setFailed(false);
    setUrl("");

    void (async () => {
      if (primary) {
        try {
          const next = await loadBlobUrl(primary, variant);
          if (!active) return;
          setUrl(next);
          return;
        } catch {
          // try secondary / token fallback
        }
      }
      if (secondary) {
        try {
          const next = await loadBlobUrl(secondary, variant);
          if (!active) return;
          setUrl(next);
          return;
        } catch {
          // token fallback
        }
      }
      if (fallbackUrl && active) {
        setUrl(fallbackUrl);
        return;
      }
      if (active) setFailed(true);
    })();

    return () => {
      active = false;
      // Do not revoke — remounts / cached pages reuse blobUrlByPath.
    };
  }, [primary, secondary, fallbackUrl, variant]);

  useEffect(() => {
  if (primary) retainBlobPath(primary);
  if (secondary) retainBlobPath(secondary);
  return () => {
    if (primary) releaseBlobPath(primary);
    if (secondary) releaseBlobPath(secondary);
  };
  }, [primary, secondary]);

  if (failed) return <span>Unavailable</span>;
  if (!url) return <span>Loading…</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={url} alt={alt} loading="lazy" />;
}
