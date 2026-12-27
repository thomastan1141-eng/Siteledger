import { grid, pad } from "./layout";
import type { Month } from "./pdf";
import { htmlToPdfCell } from "./html-to-pdf-cell";
import type { DailyPlanCellFormat } from "@/lib/types";

export type CalendarPrintCellDraft = {
  html: string;
  format: DailyPlanCellFormat;
  clientVisible: boolean;
};

export function monthDatesForKey(monthKey: string): string[] {
  return grid(monthKey)
    .flat()
    .filter((d) => d.startsWith(monthKey));
}

export function buildCalendarMonthFromDrafts(
  monthKey: string,
  draftsByDate: Record<string, CalendarPrintCellDraft | undefined>,
  options?: { clientVisibleOnly?: boolean },
): Month {
  const cells: Month["cells"] = {};
  for (const date of monthDatesForKey(monthKey)) {
    const draft = draftsByDate[date];
    if (!draft) continue;
    if (options?.clientVisibleOnly && draft.clientVisible === false) continue;
    const cell = htmlToPdfCell(draft.html, draft.format);
    if (!cell.runs.length && !cell.background) continue;
    cells[date] = cell;
  }
  return { key: monthKey, cells };
}

export function mergeMissingMonthKeys(
  selected: string[],
  loaded: Set<string>,
): string[] {
  const missing = selected.filter((k) => !loaded.has(k));
  return [...missing].sort();
}

export function dateRangeForMonthKeys(keys: string[]): {
  startDate: string;
  endDate: string;
} {
  const sorted = [...keys].sort();
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const [y, m] = last.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  return {
    startDate: `${first}-01`,
    endDate: `${last}-${pad(lastDay)}`,
  };
}