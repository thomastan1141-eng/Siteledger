"use client";

import { useEffect, useRef, useState } from "react";
import { AccordionItem } from "@/components/ui";
import { ProgressMediaGrid } from "@/components/progress/media-grid";
import { SiteButton, SiteSpinner } from "@/components/progress/primitives";
import {
  listMediaUploadDaySlice,
  type MediaPageFilters,
  type MediaUploadDaySliceResult,
} from "@/lib/services/media-pagination";
import { formatSingaporeMediaDateHeading } from "@/lib/utils";
import type { QueryDocumentSnapshot } from "firebase/firestore";

type SlicePage = MediaUploadDaySliceResult & {
  startAfter: QueryDocumentSnapshot | null;
};

export function MediaDateGroup({
  uploadDateKey,
  filters,
  userId,
  open,
  onToggle,
  workspaceId,
  canDelete,
  canManageVisibility,
  onChanged,
}: {
  uploadDateKey: string;
  filters: MediaPageFilters;
  userId: string;
  open: boolean;
  onToggle: () => void;
  workspaceId: string;
  canDelete: boolean;
  canManageVisibility: boolean;
  onChanged: () => void;
}) {
  const [pages, setPages] = useState<SlicePage[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hasNextPage, setHasNextPage] = useState(false);
  const seq = useRef(0);

  const filterSig = [
    filters.projectId,
    filters.workspaceId,
    filters.clientOnly,
    filters.type,
    filters.visibility,
  ].join("|");

  useEffect(() => {
    setPages([]);
    setPageIndex(0);
    setHasNextPage(false);
    setError("");
  }, [uploadDateKey, filterSig]);

  useEffect(() => {
    if (!open || !userId) return;
    if (pages.length) return;
    void loadFirst();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, userId, uploadDateKey, filterSig, pages.length]);

  async function loadFirst(bypassCache?: boolean) {
    const id = ++seq.current;
    setLoading(true);
    setError("");
    try {
      const slice = await listMediaUploadDaySlice(
        userId,
        filters,
        uploadDateKey,
        null,
        { bypassCache },
      );
      if (id !== seq.current) return;
      setPages([{ ...slice, startAfter: null }]);
      setPageIndex(0);
      setHasNextPage(slice.hasNextPage);
    } catch (err) {
      if (id !== seq.current) return;
      setPages([]);
      setError(err instanceof Error ? err.message : "Could not load media.");
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }

  async function goNext() {
    const current = pages[pageIndex];
    if (!current?.endCursor || !hasNextPage || loading) return;
    const id = ++seq.current;
    setLoading(true);
    setError("");
    try {
      const slice = await listMediaUploadDaySlice(
        userId,
        filters,
        uploadDateKey,
        current.endCursor,
      );
      if (id !== seq.current) return;
      if (!slice.items.length) {
        setHasNextPage(false);
        return;
      }
      setPages((prev) => [
        ...prev,
        { ...slice, startAfter: current.endCursor },
      ]);
      setPageIndex((i) => i + 1);
      setHasNextPage(slice.hasNextPage);
    } catch (err) {
      if (id !== seq.current) return;
      setError(err instanceof Error ? err.message : "Could not load media.");
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }

  function goPrevious() {
    if (pageIndex <= 0 || loading) return;
    const nextIndex = pageIndex - 1;
    setPageIndex(nextIndex);
    setHasNextPage(
      nextIndex < pages.length - 1 ||
        Boolean(pages[nextIndex]?.hasNextPage),
    );
  }

  const active = pages[pageIndex];
  const items = active?.items ?? [];

  return (
    <AccordionItem
      title={
        <span className="site-media-date-accordion-title">
          <span aria-hidden className="site-media-date-accordion-chevron">
            {open ? "▼" : "▶"}
          </span>
          {formatSingaporeMediaDateHeading(uploadDateKey)}
        </span>
      }
      open={open}
      onToggle={onToggle}
    >
      {loading && !items.length ? <SiteSpinner /> : null}
      {error ? (
        <p style={{ color: "var(--site-text-secondary)", fontSize: 14 }}>{error}</p>
      ) : null}
      {!loading && open && !items.length && !error ? (
        <p style={{ color: "var(--site-text-secondary)", fontSize: 14, margin: 0 }}>
          No media uploaded on this date.
        </p>
      ) : null}
      {items.length ? (
        <ProgressMediaGrid
          items={items}
          allowDownload
          workspaceId={workspaceId}
          canDelete={canDelete}
          canManageVisibility={canManageVisibility}
          onChanged={() => {
            void loadFirst(true);
            onChanged();
          }}
        />
      ) : null}
      {pages.length > 1 || hasNextPage ? (
        <div className="site-media-day-cursor-nav">
          <SiteButton
            type="button"
            variant="ghost"
            disabled={loading || pageIndex <= 0}
            onClick={goPrevious}
          >
            Previous
          </SiteButton>
          <SiteButton
            type="button"
            variant="ghost"
            disabled={loading || !hasNextPage}
            onClick={() => void goNext()}
          >
            Next
          </SiteButton>
        </div>
      ) : null}
    </AccordionItem>
  );
}