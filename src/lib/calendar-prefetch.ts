/** yyyy-MM month keys and inclusive date bounds for calendar prefetch (Singapore keys). */

export type CalendarPrefetchWindow = {
  startDate: string;
  endDate: string;
  monthKeys: string[];
};

function padMonth(m: number) {
  return String(m).padStart(2, "0");
}

export function monthKeyFromParts(year: number, month: number) {
  return `${year}-${padMonth(month)}`;
}

function parseCommenceMonth(commenceDate: string): { year: number; month: number } | null {
  const raw = (commenceDate || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [y, m] = raw.split("-").map(Number);
  if (!y || !m) return null;
  return { year: y, month: m };
}

function lastDayOfMonth(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}

function monthEndKey(year: number, month: number) {
  const last = lastDayOfMonth(year, month);
  return `${year}-${padMonth(month)}-${padMonth(last)}`;
}

function monthStartKey(year: number, month: number) {
  return `${year}-${padMonth(month)}-01`;
}

function addCalendarMonths(year: number, month: number, delta: number) {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

function enumerateMonthKeys(startYear: number, startMonth: number, count: number) {
  const keys: string[] = [];
  let y = startYear;
  let m = startMonth;
  for (let i = 0; i < count; i += 1) {
    keys.push(monthKeyFromParts(y, m));
    const next = addCalendarMonths(y, m, 1);
    y = next.year;
    m = next.month;
  }
  return keys;
}

export function computeCalendarPrefetchWindow(input: {
  projectCommenceDate?: string;
  viewYear: number;
  viewMonth: number;
}): CalendarPrefetchWindow {
  const commence = parseCommenceMonth(input.projectCommenceDate || "");
  const anchor = commence || {
    year: input.viewYear,
    month: input.viewMonth,
  };

  let startYear = anchor.year;
  let startMonth = anchor.month;
  let monthKeys = enumerateMonthKeys(startYear, startMonth, 12);

  const viewKey = monthKeyFromParts(input.viewYear, input.viewMonth);
  if (!monthKeys.includes(viewKey)) {
    monthKeys = [...monthKeys, viewKey].sort();
    const first = monthKeys[0]!;
    const last = monthKeys[monthKeys.length - 1]!;
    const [sy, sm] = first.split("-").map(Number);
    const [ey, em] = last.split("-").map(Number);
    startYear = sy!;
    startMonth = sm!;
    const span =
      (ey! - sy!) * 12 + (em! - sm!) + 1;
    monthKeys = enumerateMonthKeys(startYear, startMonth, span);
  }

  const endParts = monthKeys[monthKeys.length - 1]!.split("-").map(Number);
  const endYear = endParts[0]!;
  const endMonth = endParts[1]!;

  return {
    startDate: monthStartKey(startYear, startMonth),
    endDate: monthEndKey(endYear, endMonth),
    monthKeys,
  };
}

export function monthKeyFromDateKey(dateKey: string) {
  return dateKey.slice(0, 7);
}