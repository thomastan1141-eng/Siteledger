import { describe, expect, it } from "vitest";
import { grid, heights, pad, selectYear } from "@/lib/work-print-pdf/layout";
import { buildWorkScheduleTimeline } from "@/lib/work-print-pdf/build-schedule-timeline";
import type { Project, ScheduleItem } from "@/lib/types";

describe("Work Print PDF layout", () => {
  it("builds 4/5/6 week grids", () => {
    expect(grid("2026-02").length).toBe(4);
    expect(grid("2027-03").length).toBe(5);
    expect(grid("2027-05").length).toBe(6);
    expect(
      grid("2028-02")
        .flat()
        .filter((d) => d.startsWith("2028-02")).length,
    ).toBe(29);
  });

  it("selectYear preserves other years on clear", () => {
    expect(
      selectYear(selectYear(["2026-12"], 2027, true), 2027, false),
    ).toEqual(["2026-12"]);
  });

  it("distributes week heights within budget", () => {
    for (const n of [4, 5, 6]) {
      const blank = heights(Array(n).fill(0));
      expect(new Set(blank).size).toBe(1);
      const h = heights([2200, ...Array(n - 1).fill(25)]);
      expect(Math.abs(h.reduce((x, y) => x + y, 0) - 419)).toBeLessThan(0.01);
    }
  });
});

describe("Work Schedule timeline mapping", () => {
  const project = {
    startDate: "2026-01-05",
    contractCompletionDate: "2026-03-30",
    forecastCompletionDate: "2026-03-30",
  } as Project;

  const stages: ScheduleItem[] = [
    {
      id: "1",
      projectId: "p",
      name: "Demolishing work",
      plannedStartDate: "2026-01-05",
      plannedEndDate: "2026-01-18",
      sortOrder: 0,
      status: "ongoing",
      barColor: "#3F6142",
      createdAt: "",
      updatedAt: "",
    },
  ];

  it("maps week labels and inclusive bar indexes", () => {
    const t = buildWorkScheduleTimeline(project, stages);
    expect(t.weeks.length).toBeGreaterThanOrEqual(9);
    expect(t.stages[0]!.name).toBe("Demolishing work");
    const bar = t.stages[0]!;
    expect(bar.from).not.toBeNull();
    expect(bar.to).not.toBeNull();
    expect(bar.from!).toBeLessThanOrEqual(bar.to!);
  });
});

describe("Work Calendar PDF generation", () => {
  it("produces one page per selected month", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { PDFDocument } = await import("pdf-lib");
    const { calendarPDF } = await import("@/lib/work-print-pdf/pdf");
    const base = join(process.cwd(), "public", "purchases-print-pdf");
    const assets = {
      logo: new Uint8Array(readFileSync(join(base, "starry-homestead.png"))),
      regular: new Uint8Array(readFileSync(join(base, "Lato_400Regular.ttf"))),
      bold: new Uint8Array(readFileSync(join(base, "Lato_700Bold.ttf"))),
      fallback: new Uint8Array(readFileSync(join(base, "NotoSansSC-400.woff"))),
    };
    const busyKey = "2027-03";
    const cells: Record<string, { runs: { text: string }[] }> = {};
    for (let i = 8; i <= 13; i++) {
      cells[`${busyKey}-${pad(i)}`] = {
        runs: [{ text: "Masonry work\nPlumbing work" }],
      };
    }
    const bytes = await calendarPDF(
      assets,
      { address: "Sample", printed: "27 Dec 2026" },
      [
        { key: "2026-12", cells: {} },
        { key: busyKey, cells },
      ],
    );
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
  }, 60_000);
});