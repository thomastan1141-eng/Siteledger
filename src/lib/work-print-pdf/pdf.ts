// Load this module only on Print. All calendar font sizes are PDF points.
import {
  PDFDocument,
  PDFFont,
  PDFPage,
  rgb,
  clip,
  endPath,
  rectangle,
  pushGraphicsState,
  popGraphicsState,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import {
  W,
  H,
  L,
  R,
  D,
  CW,
  months,
  days,
  grid,
  heights,
  monthNumber,
} from "./layout";
export type Assets = {
  logo: Uint8Array;
  regular: Uint8Array;
  bold: Uint8Array;
  fallback?: Uint8Array;
};
export type Meta = { address: string; printed: string };
export type Run = {
  text: string;
  pt?: number;
  bold?: boolean;
  color?: string;
  background?: string;
};
export type Cell = {
  runs: Run[];
  background?: string;
  align?: "left" | "center" | "right";
};
export type Month = { key: string; cells: Record<string, Cell> };
export type Stage = {
  name: string;
  /** Zero-based inclusive week indexes; null pair = unscheduled (no bar). */
  from: number | null;
  to: number | null;
  color: string;
};
export type Timeline = {
  commence: string;
  handover: string;
  weeks: string[];
  stages: Stage[];
};
function ink(hex: string) {
  if (!/^#[a-f0-9]{6}$/i.test(hex)) throw Error("Expected #RRGGBB: " + hex);
  return rgb(
    ...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
      number,
      number,
      number,
    ]),
  );
}
type Part = {
  str: string;
  font: PDFFont;
  s: number;
  w: number;
  color: string;
  bg?: string;
};
type Line = { parts: Part[]; w: number; h: number; base: number };
async function renderer(assets: Assets, meta: Meta, title: string) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(title);
  doc.setAuthor("SiteLedger");
  const logo = await doc.embedPng(assets.logo);
  const fonts = await Promise.all(
    [
      assets.regular,
      assets.bold,
      ...(assets.fallback ? [assets.fallback] : []),
    ].map((f) => doc.embedFont(f, { subset: true })),
  );
  const sets = fonts.map((f) => new Set(f.getCharacterSet()));
  let p: PDFPage;
  function box(x: number, y: number, w: number, h: number, col: string) {
    p.drawRectangle({ x, y: H - y - h, width: w, height: h, color: ink(col) });
  }
  function rule(
    x: number,
    y: number,
    x2: number,
    y2: number,
    w = 0.6,
    col = "#252525",
  ) {
    p.drawLine({
      start: { x, y: H - y },
      end: { x: x2, y: H - y2 },
      thickness: w,
      color: ink(col),
    });
  }
  function lines(runs: Run[], width: number) {
    const out: Line[] = [];
    let line: Line = { parts: [], w: 0, h: 0, base: 0 };
    function finish(s = 9.5) {
      if (!line.h) {
        line.h = s * 1.26;
        line.base = s;
      }
      out.push(line);
      line = { parts: [], w: 0, h: 0, base: 0 };
    }
    for (const r of runs) {
      const s = r.pt ?? 9.5;
      if (!Number.isFinite(s) || s <= 0) throw Error("Invalid font size");
      for (const token of r.text
        .replace(/\r\n?/g, "\n")
        .replace(/\t/g, "    ")
        .match(/\n| +|[^ \n]+/gu) ?? []) {
        if (token === "\n") {
          finish(s);
          continue;
        }
        const parts: Part[] = [];
        for (const ch of token) {
          const cp = ch.codePointAt(0)!,
            i = sets[r.bold ? 1 : 0].has(cp) ? (r.bold ? 1 : 0) : 2;
          if (!sets[i]?.has(cp))
            throw Error(
              "Missing font for " + ch + " (U+" + cp.toString(16) + ")",
            );
          const prev = parts.at(-1);
          if (prev && prev.font === fonts[i]) prev.str += ch;
          else
            parts.push({
              str: ch,
              font: fonts[i],
              s,
              w: 0,
              color: r.color ?? "#000000",
              bg: r.background,
            });
        }
        for (const part of parts)
          part.w = part.font.widthOfTextAtSize(part.str, s);
        const tw = parts.reduce((a, b) => a + b.w, 0);
        if (line.w && line.w + tw > width) {
          finish();
          if (token.trim() === "") continue;
        }
        for (const part of parts) {
          const chunks =
            part.w <= width
              ? [part]
              : [...part.str].map((str) => ({
                  ...part,
                  str,
                  w: part.font.widthOfTextAtSize(str, s),
                }));
          for (const a of chunks) {
            if (line.w && line.w + a.w > width) finish();
            line.parts.push(a);
            line.w += a.w;
            line.h = Math.max(line.h, s * 1.26);
            line.base = Math.max(line.base, s);
          }
        }
      }
    }
    if (line.parts.length) finish();
    return out;
  }
  function draw(l: Line, x: number, y: number, align = "left") {
    let xx = x - (align === "center" ? l.w / 2 : align === "right" ? l.w : 0);
    for (const a of l.parts) {
      if (a.bg) box(xx, y - a.s, a.w, a.s * 1.24, a.bg);
      p.drawText(a.str, {
        x: xx,
        y: H - y,
        size: a.s,
        font: a.font,
        color: ink(a.color),
      });
      xx += a.w;
    }
  }
  function text(
    s: string,
    x: number,
    y: number,
    pt: number,
    bold = false,
    align = "left",
    color = "#000000",
  ) {
    const l = lines([{ text: s, pt, bold, color }], 1e6)[0];
    if (l) draw(l, x, y, align);
  }
  function header(i: number, n: number) {
    p = doc.addPage([W, H]);
    p.drawImage(logo, { x: 25, y: H - 55, width: 136, height: 30.5 });
    text("Starry Home Pte Ltd", 27, 70, 10.5, true);
    text(title, R, 43, 20, true, "right");
    const a = lines([{ text: meta.address, bold: true, pt: 11 }], R - 180);
    if (a.length > 2) throw Error("Project address exceeds two lines");
    a.forEach((l, j) => draw(l, R, 69 + (j + 1 - a.length) * 14, "right"));
    text(meta.printed, L, 574, 9);
    text("SiteLedger", W / 2, 574, 7, false, "center");
    text("Page " + i + " of " + n, R, 574, 9, true, "right");
  }
  function calendar(m: Month, i: number, n: number) {
    header(i, n);
    text(
      months[monthNumber(m.key) - 1] + " " + m.key.slice(0, 4),
      L,
      101,
      16,
      true,
    );
    days.forEach((d, j) => text(d, L + (j + 0.5) * CW, 125, 9, true, "center"));
    const rows = grid(m.key).map((week) =>
      week.map((date) => {
        const active = date.startsWith(m.key),
          cell = active ? m.cells[date] : undefined;
        return { date, active, cell, ls: lines(cell?.runs ?? [], CW - 12) };
      }),
    );
    const hs = heights(
      rows.map((row) =>
        Math.max(...row.map((d) => d.ls.reduce((a, l) => a + l.h, 0))),
      ),
    );
    let y = 134;
    const edges = [109, 134];
    rows.forEach((row, k) => {
      const h = hs[k];
      row.forEach(({ date, active, cell, ls }, j) => {
        const x = L + CW * j,
          align = cell?.align ?? "left";
        box(x, y, CW, h, active ? (cell?.background ?? "#FFFFFF") : "#F4F4F2");
        text(
          String(Number(date.slice(-2))),
          x + 6,
          y + 15,
          11,
          true,
          "left",
          active ? "#000000" : "#959595",
        );
        p.pushOperators(
          pushGraphicsState(),
          rectangle(x + 4, H - y - h + 4, CW - 8, h - 23),
          clip(),
          endPath(),
        );
        let yy = y + 20;
        for (const l of ls) {
          if (yy + l.h > y + h - 4 + 0.001) break;
          draw(
            l,
            x + (align === "center" ? CW / 2 : align === "right" ? CW - 6 : 6),
            yy + l.base,
            align,
          );
          yy += l.h;
        }
        p.pushOperators(popGraphicsState());
      });
      y += h;
      edges.push(y);
    });
    for (const v of edges) rule(L, v, R, v, 0.7);
    for (let j = 0; j <= 7; j++) rule(L + j * CW, 109, L + j * CW, 553, 0.65);
  }
  function schedule(data: Timeline) {
    const { weeks, stages } = data;
    const N = weeks.length;
    const M = stages.length;
    if (!N) throw Error("No timeline dates");
    const x0 = 168;
    const w = (R - x0) / N;
    const top = 124;
    const budget = 388;
    const maxRow = budget / 23;
    const minPt = 7.5;
    const fail = (reason: string): never => {
      throw Error("Cannot fit this schedule on one A4 at 7.5 pt. " + reason);
    };
    const measureWidth = (label: string, pt: number, bold = false) =>
      lines([{ text: label, pt, bold }], 1e6)[0]?.w ?? 0;
    const scaled = (label: string, pt: number, limit: number, bold = false) =>
      Math.min(pt, (pt * limit) / Math.max(0.001, measureWidth(label, pt, bold)));
    const cols = weeks.map((raw, j) => {
      const label = raw.trim();
      const limit = w - 3;
      let head = "WEEK " + (j + 1);
      if (scaled(head, 8.4, limit, true) < minPt) head = "W" + (j + 1);
      const hs = scaled(head, 8.4, limit, true);
      const m = /^(\d{1,2})\s+([A-Za-z]{3})\s*[–—-]\s*(\d{1,2})\s+([A-Za-z]{3})$/.exec(
        label,
      );
      let parts = [label];
      if (m) {
        const [, a, b, c, d] = m;
        const compact = a + "–" + c + " " + b;
        parts =
          b === d && scaled(compact, 8, limit) >= minPt
            ? [compact]
            : [a + " " + b + " –", c + " " + d];
        if (scaled(parts[0]!, 7.8, limit) < minPt) parts = [a + " " + b, c + " " + d];
      }
      const ds = Math.min(
        ...parts.map((q) => scaled(q, parts.length === 1 ? 8 : 7.8, limit)),
      );
      if (!label || /[\r\n]/.test(label) || Math.min(hs, ds) < minPt)
        fail("Check the week labels or number of weeks.");
      return { head, hs, parts, ds };
    });
    const anchors: [number, number, number][] = [
      [23, 9.4, 10],
      [25, 9, 9],
      [29, 8.6, 7.8],
      [30, 8.5, 7.5],
      [35, 8, 6.5],
      [40, 7.5, 5.5],
    ];
    function interpolate(col: number) {
      if (M <= 23) return anchors[0]![col]!;
      for (let i = 1; i < anchors.length; i++) {
        const a = anchors[i - 1]!;
        const b = anchors[i]!;
        if (M <= b[0]) return a[col]! + ((M - a[0]) * (b[col]! - a[col]!)) / (b[0] - a[0]);
      }
      return anchors[anchors.length - 1]![col]!;
    }
    const rowCap = Math.min(maxRow, budget / Math.max(1, M));
    function measureRows(pt: number) {
      return stages.map((s) => {
        const ls = lines([{ text: s.name, pt, bold: true }], 128);
        const h = Math.max(1, ls.length) * pt * 1.12 + 1.2;
        return { ls, h };
      });
    }
    let fs = interpolate(1);
    let rows = measureRows(fs);
    const totalHeight = () => rows.reduce((v, r) => v + r.h, 0);
    while (totalHeight() > budget + 0.001 && fs > minPt) {
      fs = Math.max(minPt, Math.round((fs - 0.1) * 100) / 100);
      rows = measureRows(fs);
    }
    if (totalHeight() > budget + 0.001)
      fail("Shorten long stage names or reduce the number of stages.");
    const spare = (budget - totalHeight()) / Math.max(1, M);
    const sizes = rows.map((r) => Math.min(Math.max(rowCap, r.h), r.h + spare));
    const bottom = top + sizes.reduce((a, b) => a + b, 0);
    const keys = ["Commencement", "Target handover"];
    const dates = [data.commence, data.handover];
    const datePt = Math.min(
      ...dates.map((v, i) =>
        scaled(v, 9, x0 - L - 18 - measureWidth(keys[i]!, 9, true), true),
      ),
    );
    if (datePt < minPt) fail("Use the short date format DD MMM YYYY.");
    header(1, 1);
    keys.forEach((key, i) => {
      text(key, L + 7, 101 + 14 * i, 9, true);
      text(dates[i]!, x0 - 7, 101 + 14 * i, datePt, true, "right");
    });
    cols.forEach(({ head, hs, parts, ds }, j) => {
      const x = x0 + (j + 0.5) * w;
      text(head, x, 98, hs, true, "center");
      parts.forEach((s, k) =>
        text(s, x, parts.length === 1 ? 115 : 109 + k * 10, ds, false, "center"),
      );
    });
    for (let j = 1; j < N; j++) rule(x0 + j * w, 87, x0 + j * w, bottom, 0.45, "#888888");
    let y = top;
    rows.forEach(({ ls }, i) => {
      const s = stages[i]!;
      const mid = y + sizes[i]! / 2;
      ls.forEach((l, k) =>
        draw(
          l,
          L + 7,
          mid + fs * 0.34 + (k - (ls.length - 1) / 2) * fs * 1.12,
        ),
      );
      if (s.from != null || s.to != null) {
        if (
          !Number.isInteger(s.from) ||
          !Number.isInteger(s.to) ||
          s.from! < 0 ||
          s.to! < s.from! ||
          s.to! >= N
        )
          throw Error("Check timeline dates for " + s.name);
        const left = x0 + s.from! * w + 2;
        const right = x0 + (s.to! + 1) * w - 2;
        const r = Math.min(interpolate(2), sizes[i]! - 2, right - left) / 2;
        if (r <= 0) fail("Check the stage duration.");
        box(left + r, mid - r, right - left - r * 2, 2 * r, s.color);
        for (const bx of [left + r, right - r])
          p.drawCircle({ x: bx, y: H - mid, size: r, color: ink(s.color) });
      }
      y += sizes[i]!;
      if (i < M - 1) rule(L, y, R, y, 0.4, "#888888");
    });
    for (const yLine of new Set([87, top, bottom])) rule(L, yLine, R, yLine, 0.8);
    for (const x of [L, x0, R]) rule(x, 87, x, bottom, 0.8);
    text("Remarks", L, bottom + 17, 9.5, true);
    text(
      "This work schedule serves as a general guideline for the planned sequence and timeline of works.",
      L,
      bottom + 30,
      9,
    );
    text(
      "The actual schedule may be adjusted according to site conditions, material availability, and the progress of works.",
      L,
      bottom + 42,
      9,
    );
  }
  return { doc, calendar, schedule };
}
export async function calendarPDF(a: Assets, m: Meta, entries: Month[]) {
  const list = [...new Map(entries.map((e) => [e.key, e])).values()].sort(
    (x, y) => x.key.localeCompare(y.key),
  );
  if (!list.length) throw Error("Select a month");
  const r = await renderer(a, m, "Work Calendar");
  list.forEach((e, i) => r.calendar(e, i + 1, list.length));
  return r.doc.save();
}
export async function schedulePDF(a: Assets, m: Meta, t: Timeline) {
  const r = await renderer(a, m, "Work Schedule");
  r.schedule(t);
  return r.doc.save();
}
