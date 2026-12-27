/**
 * Work Schedule PDF v2 sample files.
 * Run: npx tsx scripts/work-schedule-pdf-v2-samples.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { months } from "../src/lib/work-print-pdf/layout";
import type { Stage } from "../src/lib/work-print-pdf/pdf";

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
    handover: "31 Oct 2026",
    stages,
  };
}

async function main() {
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
  const { schedulePDF } = await import("../src/lib/work-print-pdf/pdf");
  const out = join(process.cwd(), "test-output", "work-schedule-pdf-v2");
  mkdirSync(out, { recursive: true });

  const specs: { file: string; w: number; n: number }[] = [
    { file: "Work-Schedule-8W-10S.pdf", w: 8, n: 10 },
    { file: "Work-Schedule-16W-9S.pdf", w: 16, n: 9 },
    { file: "Work-Schedule-16W-23S.pdf", w: 16, n: 23 },
    { file: "Work-Schedule-16W-29S.pdf", w: 16, n: 29 },
    { file: "Work-Schedule-16W-40S.pdf", w: 16, n: 40 },
    { file: "Work-Schedule-24W-40S.pdf", w: 24, n: 40 },
  ];

  for (const { file, w, n } of specs) {
    const stages =
      w === 16 && fixtures[String(n)]
        ? fixtures[String(n)]!
        : Array.from({ length: n }, (_, j) => ({
            name: `Stage ${j + 1}`,
            from: j % w,
            to: Math.min(w - 1, (j % w) + 1),
            color: "#5D796B",
          }));
    const bytes = await schedulePDF(assets, meta, timeline(w, stages));
    writeFileSync(join(out, file), bytes);
    console.log("Wrote", file);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});