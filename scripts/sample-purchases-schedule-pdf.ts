/**
 * Generates a fixture PDF (no Firebase images) for local visual check.
 * Run: npx tsx scripts/sample-purchases-schedule-pdf.ts
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

async function main() {
  console.log("loading module…");
  const { generateSchedulePdfBytes } = await import(
    "../src/lib/purchases-print-pdf/generate-schedule-pdf"
  );
  console.log("generating…");
  const gen = generateSchedulePdfBytes;
  const rows = Array.from({ length: 11 }, (_, i) => ({
    serial: i + 1,
    itemName: `Sample Item ${i + 1}`,
    specifications:
      i % 3 === 0 ? "12W  ·  Black  ·  3000K  ·  Cut-out 75mm" : "",
    description:
      i === 3
        ? "Multi-line description\nSecond line for wrap test."
        : "Ceiling recessed light",
    quantity: String((i % 5) + 1),
    location:
      i % 2 === 0
        ? "Living Room / Kitchen"
        : "主卧 / Bathroom",
  }));
  const bytes = await gen({
    title: "Lighting Schedule",
    projectAddress: "19 Burnfoot Terrace Sample",
    rows,
    imageBytes: rows.map(() => null),
  });
  const dir = join(process.cwd(), "test-output", "purchases-print-pdf");
  mkdirSync(dir, { recursive: true });
  const out = join(dir, "Lighting-Schedule-sample-11-items.pdf");
  writeFileSync(out, bytes);
  console.log("Wrote", out);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});