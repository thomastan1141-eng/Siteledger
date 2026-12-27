export const months =
  "January February March April May June July August September October November December".split(
    " ",
  );
export const days = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday"
  .toUpperCase()
  .split(" ");
export const W = 841.889764,
  H = 595.275591,
  L = 26,
  R = W - L,
  D = R - L,
  CW = D / 7;
export const pad = (i: number) => String(i).padStart(2, "0");
export function monthNumber(key: string) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[012])$/.test(key))
    throw Error("Invalid year-month: " + key);
  return Number(key.slice(-2));
}
export function selectYear(keys: string[], year: number, add: boolean) {
  const next = new Set(keys);
  for (let i = 1; i <= 12; i++) {
    const k = year + "-" + pad(i);
    if (add) next.add(k);
    else next.delete(k);
  }
  return [...next].sort();
}
export function grid(key: string) {
  const m = monthNumber(key),
    y = Number(key.slice(0, 4));
  const start = Date.UTC(y, m - 1, 1),
    offset = new Date(start).getUTCDay();
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((offset + count) / 7) }, (_, w) =>
    Array.from({ length: 7 }, (_, i) =>
      new Date(start + (w * 7 + i - offset) * 86400000)
        .toISOString()
        .slice(0, 10),
    ),
  );
}
// Reserve the date band first. Distribute slack evenly or cap the tallest weeks first.
export function heights(needs: number[], budget = 419) {
  const a = needs.map((h) => 34 + h),
    sum = a.reduce((x, y) => x + y, 0);
  if (sum <= budget) return a.map((h) => h + (budget - sum) / a.length);
  let left = budget,
    n = a.length;
  for (const h of [...a].sort((p, q) => p - q)) {
    if (h >= left / n) break;
    left -= h;
    n--;
  }
  return a.map((h) => Math.min(h, left / n));
}
