import { readFileSync } from "node:fs";
import { join } from "node:path";

async function main() {
  const { PDFDocument, rgb } = await import("pdf-lib");
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const base = join(process.cwd(), "public", "purchases-print-pdf");

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const lato = readFileSync(join(base, "Lato_400Regular.ttf"));
  const noto = readFileSync(join(base, "NotoSansSC-400.woff"));

  console.error("embed lato…");
  const latoFont = await pdfDoc.embedFont(lato, { subset: true });
  console.error("embed noto subset…");
  const cjk = await pdfDoc.embedFont(noto, { subset: true });
  console.error("draw…");
  const page = pdfDoc.addPage([595, 842]);
  page.drawText("Hello 主卧", { x: 50, y: 800, size: 12, font: cjk, color: rgb(0, 0, 0) });
  page.drawText("World", { x: 50, y: 780, size: 12, font: latoFont, color: rgb(0, 0, 0) });
  console.error("save…");
  const t0 = Date.now();
  const bytes = await pdfDoc.save();
  console.error("save done", bytes.length, Date.now() - t0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});