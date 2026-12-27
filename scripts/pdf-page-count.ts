import { readFileSync } from "node:fs";
import { join } from "node:path";

async function main() {
  const path = join(
    process.cwd(),
    "test-output",
    "purchases-print-pdf",
    "Lighting-Schedule-sample-11-items.pdf",
  );
  const bytes = readFileSync(path);
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes);
  console.log("pages", doc.getPageCount(), "bytes", bytes.length);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});