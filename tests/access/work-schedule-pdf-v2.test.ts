import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { months } from "@/lib/work-print-pdf/layout";
import type { Stage } from "@/lib/work-print-pdf/pdf";

const base = join(process.cwd(), "public", "purchases-print-pdf");
const assets = {
  logo: new Uint8Array(readFileSync(join(base, "starry-homestead.png"))),
  regular: new Uint8Array(readFileSync(join(base, "Lato_400Regular.ttf"))),
  bold: new Uint8Array(readFileSync(join(base, "Lato_700Bold.ttf"))),
  fallback: new Uint8Array(readFileSync(join(base, "NotoSansSC-400.woff"))),
};
const meta = {
  address: "19 Burnfoot Terrace Singapore 459811",
  printed: "27 Dec 2026",
};

const fixtures = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests", "fixtures", "work-schedule-v2.json"),
    "utf8",
  ),
) as Record<string, Stage[]>;

function day(i: number) {
  const d = new Date(Date.UTC(2026, 6, 15 + i));
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]!.slice(0, 3)}`;
}

function timeline(weeks: number, stages: Stage[]) {
  return {
    weeks: Array.from(
      { length: weeks },
      (_, i) => `${day(i * 7)} – ${day(i * 7 + 6)}`,
    ),
    commence: "15 Jul 2026",
    handover: weeks === 16 ? "31 Oct 2026" : `${day(weeks * 7 - 1)} 2026`,
    stages,
  };
}

describe("Work Schedule PDF v2 single page", () => {
  const combos: [number, number][] = [
    [4, 5],
    [8, 10],
    [9, 9],
    [12, 23],
    [13, 25],
    [16, 9],
    [16, 23],
    [16, 29],
    [16, 40],
    [18, 35],
    [20, 40],
    [24, 40],
  ];

  it.each(combos)("T %i weeks × %i stages → 1 A4 page", async (w, n) => {
    const { schedulePDF } = await import("@/lib/work-print-pdf/pdf");
    const rows =
      w === 16 && fixtures[String(n)]
        ? fixtures[String(n)]!
        : Array.from({ length: n }, (_, j) => ({
            name: `Stage ${j + 1}`,
            from: j % w,
            to: Math.min(w - 1, (j % w) + 1),
            color: "#5D796B",
          }));
    const pdf = await schedulePDF(assets, meta, timeline(w, rows));
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0)!.getSize();
    expect(Math.abs(width - 841.89)).toBeLessThan(0.02);
    expect(Math.abs(height - 595.28)).toBeLessThan(0.02);
  }, 60_000);

  it("T16×23 regression: was 4 pages, now 1", async () => {
    const { schedulePDF } = await import("@/lib/work-print-pdf/pdf");
    const rows = Array.from({ length: 23 }, (_, j) => ({
      name: `Stage ${j + 1}`,
      from: j % 16,
      to: Math.min(15, (j % 16) + 1),
      color: "#5D796B",
    }));
    const doc = await PDFDocument.load(
      await schedulePDF(assets, meta, timeline(16, rows)),
    );
    expect(doc.getPageCount()).toBe(1);
  }, 60_000);

  it("T26 — 0 stages still one page", async () => {
    const { schedulePDF } = await import("@/lib/work-print-pdf/pdf");
    const doc = await PDFDocument.load(
      await schedulePDF(assets, meta, timeline(8, [])),
    );
    expect(doc.getPageCount()).toBe(1);
  }, 60_000);

  it("T25 — overcapacity throws", async () => {
    const { schedulePDF } = await import("@/lib/work-print-pdf/pdf");
    const row: Stage = {
      name: "Carpentry measurement and confirmation of full construction drawings",
      from: 0,
      to: 15,
      color: "#AF824B",
    };
    await expect(
      schedulePDF(assets, meta, timeline(16, Array(60).fill(row))),
    ).rejects.toThrow(/Cannot fit/);
  }, 60_000);
});

describe("Work Calendar regression (unchanged)", () => {
  it("two months → two pages", async () => {
    const { calendarPDF } = await import("@/lib/work-print-pdf/pdf");
    const cal = await calendarPDF(assets, meta, [
      { key: "2027-03", cells: {} },
      { key: "2027-04", cells: {} },
    ]);
    expect((await PDFDocument.load(cal)).getPageCount()).toBe(2);
  }, 60_000);
});