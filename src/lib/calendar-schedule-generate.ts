import type { ScheduleItem, WorkCategory } from "@/lib/types";
import { eachDateKeyInclusive } from "@/lib/utils";

const DEFAULT_LINE_STYLE = "color:#000000;font-size:12px;font-weight:normal";

function utcDayOfWeek(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

function isSunday(dateKey: string) {
  return utcDayOfWeek(dateKey) === 0;
}

function compareDateKeys(a: string, b: string) {
  return a.localeCompare(b);
}

function clampDateKey(key: string, min: string, max: string) {
  if (compareDateKeys(key, min) < 0) return min;
  if (compareDateKeys(key, max) > 0) return max;
  return key;
}

function stageBounds(stage: ScheduleItem): { start: string; end: string } | null {
  const start = (stage.actualStartDate || stage.plannedStartDate || "").trim();
  const end = (stage.actualEndDate || stage.plannedEndDate || "").trim();
  if (!start || !end) return null;
  if (compareDateKeys(end, start) < 0) return { start: end, end: start };
  return { start, end };
}

function categoryLabel(
  stage: ScheduleItem,
  categoryNameById: Record<string, string>,
) {
  const fromName = stage.name?.trim() || "";
  if (fromName) return fromName;
  const fromCategory = stage.categoryId
    ? categoryNameById[stage.categoryId]?.trim()
    : "";
  return fromCategory;
}

function linesToHtml(lines: string[]) {
  if (!lines.length) return "";
  return lines
    .map(
      (line) =>
        `<span style="${DEFAULT_LINE_STYLE}">${line
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")}</span>`,
    )
    .join("<br/>");
}

export type ScheduleCalendarGeneration = {
  date: string;
  contentHtml: string;
};

/**
 * Build Mon–Sat calendar cell HTML for every day in [commence, handover].
 * Sundays are omitted (existing calendar rows are left unchanged by the caller).
 */
export function buildCalendarContentFromSchedule(input: {
  commenceDate: string;
  handoverDate: string;
  stages: ScheduleItem[];
  categories: WorkCategory[];
}): ScheduleCalendarGeneration[] {
  const commence = (input.commenceDate || "").trim();
  const handover = (input.handoverDate || "").trim();
  if (!commence || !handover) return [];

  const categoryNameById: Record<string, string> = {};
  for (const c of input.categories) {
    if (c.id && c.name) categoryNameById[c.id] = c.name;
  }

  const ordered = [...input.stages].sort((a, b) => a.sortOrder - b.sortOrder);
  const periodDays = eachDateKeyInclusive(commence, handover);
  const out: ScheduleCalendarGeneration[] = [];

  for (const day of periodDays) {
    if (isSunday(day)) continue;
    const lines: string[] = [];
    for (const stage of ordered) {
      const bounds = stageBounds(stage);
      if (!bounds) continue;
      const effStart = clampDateKey(bounds.start, commence, handover);
      const effEnd = clampDateKey(bounds.end, commence, handover);
      if (compareDateKeys(day, effStart) < 0) continue;
      if (compareDateKeys(day, effEnd) > 0) continue;
      const label = categoryLabel(stage, categoryNameById);
      if (label) lines.push(label);
    }
    out.push({ date: day, contentHtml: linesToHtml(lines) });
  }

  return out;
}