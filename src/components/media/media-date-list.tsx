"use client";

import { useEffect, useRef, useState } from "react";
import { Accordion } from "@/components/ui";
import { MediaDateGroup } from "@/components/media/media-date-group";
import { SiteButton, SiteSpinner } from "@/components/progress/primitives";
import {
  discoverMediaUploadDatesPage,
  type MediaPageFilters,
} from "@/lib/services/media-pagination";

export function MediaDateList({
  filters,
  userId,
  workspaceId,
  canDelete,
  canManageVisibility,
  onMediaChanged,
}: {
  filters: MediaPageFilters;
  userId: string;
  workspaceId: string;
  canDelete: boolean;
  canManageVisibility: boolean;
  onMediaChanged: () => void;
}) {
  const [datePageIndex, setDatePageIndex] = useState(0);
  const [dates, setDates] = useState<string[]>([]);
  const [discovering, setDiscovering] = useState(true);
  const [hasNextDatePage, setHasNextDatePage] = useState(false);
  const [discoverError, setDiscoverError] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [refreshTick, setRefreshTick] = useState(0);
  const bypassCacheRef = useRef(false);
  /** Page index -> beforeExclusive cursor for that page (page 0 = null). */
  const pageBeforeRef = useRef<Record<number, string | null>>({ 0: null });
  const seq = useRef(0);

  const filterSig = [
    filters.projectId,
    filters.workspaceId,
    filters.clientOnly,
    filters.type,
    filters.visibility,
  ].join("|");

  useEffect(() => {
    setDatePageIndex(0);
    pageBeforeRef.current = { 0: null };
    setExpanded(new Set());
  }, [filterSig]);

  useEffect(() => {
    if (!userId) return;
    const requestId = ++seq.current;
    let cancelled = false;

    (async () => {
      setDiscovering(true);
      setDiscoverError("");
      setDates([]);
      setHasNextDatePage(false);
      const beforeExclusive =
        datePageIndex === 0
          ? null
          : (pageBeforeRef.current[datePageIndex] ?? null);

      if (datePageIndex > 0 && !beforeExclusive) {
        setDiscovering(false);
        setDiscoverError("Open the previous date page first.");
        return;
      }

      try {
        const result = await discoverMediaUploadDatesPage(userId, filters, {
          pageIndex: datePageIndex,
          beforeExclusive,
          bypassCache: bypassCacheRef.current,
          onDateDiscovered: (dateKey) => {
            if (cancelled || requestId !== seq.current) return;
            setDates((prev) =>
              prev.includes(dateKey) ? prev : [...prev, dateKey],
            );
          },
        });
        if (cancelled || requestId !== seq.current) return;
        setDates(result.dateKeys);
        setHasNextDatePage(result.hasNextPage);
        if (result.nextPageBeforeExclusive) {
          pageBeforeRef.current[datePageIndex + 1] =
            result.nextPageBeforeExclusive;
        }
      } catch (err) {
        if (cancelled || requestId !== seq.current) return;
        setDates([]);
        setDiscoverError(
          err instanceof Error ? err.message : "Could not load upload dates.",
        );
      } finally {
        if (requestId === seq.current) {
          bypassCacheRef.current = false;
          setDiscovering(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, filterSig, datePageIndex, filters, refreshTick]);

  function handleMediaChanged() {
    onMediaChanged();
    bypassCacheRef.current = true;
    setRefreshTick((n) => n + 1);
  }

  function toggle(dateKey: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(dateKey)) next.delete(dateKey);
      else next.add(dateKey);
      return next;
    });
  }

  return (
    <div className="site-media-date-list">
      {discovering && !dates.length ? <SiteSpinner /> : null}
      {discoverError ? (
        <p style={{ color: "var(--site-text-secondary)", fontSize: 14 }}>
          {discoverError}
        </p>
      ) : null}
      {!discovering && !dates.length && !discoverError ? (
        <p style={{ color: "var(--site-text-secondary)", fontSize: 14 }}>
          No media matches these filters yet.
        </p>
      ) : null}

      <Accordion className="site-media-date-accordion">
        {dates.map((dateKey) => (
          <MediaDateGroup
            key={`${datePageIndex}-${dateKey}`}
            uploadDateKey={dateKey}
            filters={filters}
            userId={userId}
            open={expanded.has(dateKey)}
            onToggle={() => toggle(dateKey)}
            workspaceId={workspaceId}
            canDelete={canDelete}
            canManageVisibility={canManageVisibility}
            onChanged={handleMediaChanged}
          />
        ))}
      </Accordion>

      {dates.length || datePageIndex > 0 ? (
        <div className="site-media-date-window-nav">
          <SiteButton
            type="button"
            variant="ghost"
            disabled={discovering || datePageIndex <= 0}
            onClick={() => setDatePageIndex((i) => Math.max(0, i - 1))}
          >
            Previous
          </SiteButton>
          <SiteButton
            type="button"
            variant="ghost"
            disabled={discovering || !hasNextDatePage}
            onClick={() => setDatePageIndex((i) => i + 1)}
          >
            Next
          </SiteButton>
        </div>
      ) : null}
    </div>
  );
}