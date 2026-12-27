"use client";

import type { DailyPlan } from "@/lib/types";
import { STALE } from "./stale-times";

export type CalendarRangeCacheEntry = {
  plans: DailyPlan[];
  startDate: string;
  endDate: string;
  monthKeys: string[];
  fetchedAt: number;
};

const rangeByScope = new Map<string, CalendarRangeCacheEntry>();
const projectLru: string[] = [];
const MAX_PROJECT_SCOPES = 5;

function touchLru(scope: string) {
  const idx = projectLru.indexOf(scope);
  if (idx >= 0) projectLru.splice(idx, 1);
  projectLru.push(scope);
  while (projectLru.length > MAX_PROJECT_SCOPES) {
    const evict = projectLru.shift();
    if (evict) rangeByScope.delete(evict);
  }
}

export function peekCalendarRangeCache(
  scope: string,
  startDate: string,
  endDate: string,
): { entry: CalendarRangeCacheEntry; fresh: boolean } | undefined {
  const hit = rangeByScope.get(scope);
  if (!hit) return undefined;
  if (hit.startDate !== startDate || hit.endDate !== endDate) return undefined;
  const fresh = Date.now() - hit.fetchedAt < STALE.calendar;
  return { entry: hit, fresh };
}

export function setCalendarRangeCache(
  scope: string,
  input: Omit<CalendarRangeCacheEntry, "fetchedAt">,
) {
  rangeByScope.set(scope, { ...input, fetchedAt: Date.now() });
  touchLru(scope);
}

export function patchCalendarPlansInCache(
  scope: string,
  patchByDate: Record<string, DailyPlan | null>,
) {
  const hit = rangeByScope.get(scope);
  if (!hit) return;
  const byDate = new Map(hit.plans.map((p) => [p.date, p]));
  for (const [date, plan] of Object.entries(patchByDate)) {
    if (plan === null) byDate.delete(date);
    else byDate.set(date, plan);
  }
  hit.plans = [...byDate.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  hit.fetchedAt = Date.now();
}

export function clearCalendarCacheForUid(uid: string) {
  const prefix = `${uid}|`;
  for (const key of [...rangeByScope.keys()]) {
    if (key.startsWith(prefix)) rangeByScope.delete(key);
  }
  for (let i = projectLru.length - 1; i >= 0; i -= 1) {
    if (projectLru[i]!.startsWith(prefix)) projectLru.splice(i, 1);
  }
}