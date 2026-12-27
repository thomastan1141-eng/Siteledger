import { generateSchedulePdfBytes } from "../src/lib/purchases-print-pdf/generate-schedule-pdf";

async function run(label: string, location: string) {
  const t0 = Date.now();
  console.error(`[${label}] start`);
  const bytes = await generateSchedulePdfBytes({
    title: "Lighting Schedule",
    projectAddress: "19 Test",
    rows: [
      {
        serial: 1,
        itemName: "A",
        specifications: "",
        description: "x",
        quantity: "1",
        location,
      },
    ],
    imageBytes: [null],
  });
  console.error(`[${label}] done ${bytes.length} bytes in ${Date.now() - t0}ms`);
}

async function main() {
  await run("ascii", "Living");
  await run("cjk", "主卧 / Bathroom");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});