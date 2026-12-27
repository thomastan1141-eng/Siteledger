/**
 * Generates Work PDF sample files for local verification.
 * Run: npx tsx scripts/work-pdf-samples.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pad } from "../src/lib/work-print-pdf/layout";

async function main() {
  const base = join(process.cwd(), "public", "purchases-print-pdf");
  const assets = {
    logo: new Uint8Array(readFileSync(join(base, "starry-homestead.png"))),
    regular: new Uint8Array(readFileSync(join(base, "Lato_400Regular.ttf"))),
    bold: new Uint8Array(readFileSync(join(base, "Lato_700Bold.ttf"))),
    fallback: new Uint8Array(readFileSync(join(base, "NotoSansSC-400.woff"))),
  };
  const meta = { address: "19 Sample Terrace", printed: "27 Dec 2026" };
  const { calendarPDF, schedulePDF } = await import(
    "../src/lib/work-print-pdf/pdf"
  );

  const names = [
    "Demolishing work",
    "Masonry work",
    "Waterproofing work",
    "Plumbing work",
    "Electrical cabling",
    "Aluminium work",
    "Air con trunking",
    "Carpentry measure & confirm drawing",
    "Carpentry fabrication",
    "Painting work",
    "1st General washing",
    "Carpentry installation",
    "Table top measure",
    "Lighting installation",
    "Door install",
    "Air con unit install and testing",
    "Glass install",
    "Sanitary installation",
    "Table top install",
    "Joint inspection",
    "General washing",
    "Touch up painting",
  ];

  const schedule12 = await schedulePDF(assets, meta, {
    commence: "5 Jan 2026",
    handover: "30 Mar 2026",
    weeks: Array.from({ length: 12 }, (_, i) => {
      const d = 5 + i * 7;
      return `${d} Jan – ${d + 6} Jan`;
    }),
    stages: names.slice(0, 22).map((name, i) => ({
      name,
      from: Math.floor((i * 12) / 22),
      to: Math.min(11, Math.floor(((i + 1) * 12) / 22)),
      color: i % 3 === 0 ? "#3F6142" : i % 3 === 1 ? "#5B7A8C" : "#C4A35A",
    })),
  });

  const schedule9 = await schedulePDF(assets, meta, {
    commence: "5 Jan 2026",
    handover: "7 Mar 2026",
    weeks: Array.from({ length: 9 }, (_, i) => `W${i + 1}`),
    stages: names.slice(0, 10).map((name, i) => ({
      name,
      from: i,
      to: Math.min(8, i + 1),
      color: "#3F6142",
    })),
  });

  const longWeeks = 18;
  const scheduleLong = await schedulePDF(assets, meta, {
    commence: "1 Jan 2026",
    handover: "30 Apr 2026",
    weeks: Array.from({ length: longWeeks }, (_, i) => `Week line ${i + 1}`),
    stages: names.map((name, i) => ({
      name,
      from: Math.floor((i * longWeeks) / names.length),
      to: Math.min(
        longWeeks - 1,
        Math.floor(((i + 1) * longWeeks) / names.length),
      ),
      color: "#3F6142",
    })),
  });

  const busy: { key: string; cells: Record<string, { runs: { text: string }[] }> } =
    {
      key: "2027-03",
      cells: {},
    };
  for (let i = 8; i <= 13; i++) {
    busy.cells[`2027-03-${pad(i)}`] = {
      runs: [
        {
          text: "Masonry work\nPlumbing work\nElectrical cabling\nCarpentry measure & confirm drawing",
        },
      ],
    };
  }
  busy.cells["2027-03-15"] = {
    runs: [
      { text: "Electrical cabling\n", bold: true, color: "#3F6142" } as {
        text: string;
        bold?: boolean;
        color?: string;
      },
      { text: "Aluminium work\nAir con trunking" },
    ],
  };

  const overflow = {
    key: "2027-05",
    cells: {
      "2027-05-10": {
        runs: [
          {
            text: Array.from({ length: 55 }, (_, j) => `Task ${j + 1}`).join(
              "\n",
            ),
          },
        ],
      },
    },
  };

  const calNormal = await calendarPDF(assets, meta, [busy]);
  const calBlank = await calendarPDF(assets, meta, [
    { key: "2026-12", cells: {} },
  ]);
  const calOverflow = await calendarPDF(assets, meta, [overflow]);
  const calMulti = await calendarPDF(assets, meta, [
    { key: "2026-12", cells: {} },
    busy,
    { key: "2027-04", cells: {} },
  ]);

  const out = join(process.cwd(), "test-output", "work-print-pdf");
  mkdirSync(out, { recursive: true });
  const files: [string, Uint8Array][] = [
    ["Work-Schedule-9-Weeks.pdf", schedule9],
    ["Work-Schedule-12-Weeks.pdf", schedule12],
    ["Work-Schedule-Long-Timeline.pdf", scheduleLong],
    ["Work-Calendar-Normal.pdf", calNormal],
    ["Work-Calendar-Blank.pdf", calBlank],
    ["Work-Calendar-Overflow.pdf", calOverflow],
    ["Work-Calendar-Multiple-Months.pdf", calMulti],
  ];
  for (const [name, bytes] of files) {
    writeFileSync(join(out, name), bytes);
    console.log("Wrote", name);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});