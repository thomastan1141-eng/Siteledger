import type { PDFFont, PDFPage } from "pdf-lib";
import { V4 } from "./layout-v4";
import type { PurchasesPdfRow } from "./map-pdf-rows";

const ASSET_BASE = "/purchases-print-pdf";

async function loadAssetBytes(filename: string): Promise<ArrayBuffer> {
  const name = filename.replace(/^\//, "").split("/").pop() || filename;
  if (typeof window === "undefined") {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    return readFileSync(
      join(process.cwd(), "public", "purchases-print-pdf", name),
    ).buffer as ArrayBuffer;
  }
  const res = await fetch(`${ASSET_BASE}/${name}`);
  if (!res.ok) throw new Error(`Asset missing: ${name}`);
  return res.arrayBuffer();
}

function baselineToPdf(y: number) {
  return V4.page.height - y;
}

function topToPdf(y: number, height: number) {
  return V4.page.height - y - height;
}

function isCjkChar(ch: string) {
  return /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch);
}

function pickFont(
  text: string,
  fonts: {
    lato: PDFFont;
    latoBold: PDFFont;
    cjk: PDFFont;
    cjkBold: PDFFont;
  },
  bold: boolean,
) {
  for (const ch of text) {
    if (isCjkChar(ch)) return bold ? fonts.cjkBold : fonts.cjk;
  }
  return bold ? fonts.latoBold : fonts.lato;
}

function widthOf(
  text: string,
  size: number,
  fonts: {
    lato: PDFFont;
    latoBold: PDFFont;
    cjk: PDFFont;
    cjkBold: PDFFont;
  },
  bold: boolean,
) {
  if (!text) return 0;
  let w = 0;
  let run = "";
  let runFont = pickFont(text, fonts, bold);
  const flush = () => {
    if (run) w += runFont.widthOfTextAtSize(run, size);
    run = "";
  };
  for (const ch of text) {
    const f = pickFont(ch, fonts, bold);
    if (f !== runFont && run) flush();
    runFont = f;
    run += ch;
  }
  flush();
  return w;
}

function wrapText(
  text: string,
  maxWidth: number,
  size: number,
  fonts: {
    lato: PDFFont;
    latoBold: PDFFont;
    cjk: PDFFont;
    cjkBold: PDFFont;
  },
  bold: boolean,
): string[] {
  if (!text) return [];
  const lines: string[] = [];
  const paragraphs = text.split(/\n/);
  for (const para of paragraphs) {
    if (!para) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const ch of para) {
      const next = line + ch;
      if (widthOf(next, size, fonts, bold) <= maxWidth || !line) {
        line = next;
      } else {
        lines.push(line);
        line = ch;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function wrapLocation(text: string, maxWidth: number, size: number, fonts: Parameters<typeof wrapText>[3]) {
  if (!text) return [];
  const segments = text.split(" / ").map((s) => s.trim()).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const seg of segments) {
    const candidate = current ? `${current} / ${seg}` : seg;
    if (widthOf(candidate, size, fonts, false) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    const inner = wrapText(seg, maxWidth, size, fonts, false);
    if (inner.length) {
      lines.push(...inner);
      current = "";
    } else {
      current = seg;
    }
  }
  if (current) lines.push(current);
  return lines;
}

type FontPack = {
  lato: PDFFont;
  latoBold: PDFFont;
  cjk: PDFFont;
  cjkBold: PDFFont;
};

export function measureRowHeight(row: PurchasesPdfRow, fonts: FontPack): number {
  const d = V4.description;
  const nameLines = wrapText(row.itemName, d.maxWidth, d.name, fonts, true);
  const specLines = row.specifications
    ? wrapText(row.specifications, d.maxWidth, d.spec, fonts, true)
    : [];
  const descLines = row.description
    ? wrapText(row.description, d.maxWidth, d.body, fonts, false)
    : [];
  let descHeight = 0;
  if (nameLines.length) descHeight += nameLines.length * d.lineStep;
  if (specLines.length)
    descHeight += (specLines.length > 0 ? d.sectionStep : 0) + specLines.length * d.lineStep;
  if (descLines.length)
    descHeight += (nameLines.length || specLines.length ? d.sectionStep : 0) + descLines.length * d.lineStep;

  const locLines = wrapLocation(row.location, V4.location.maxWidth, V4.location.size, fonts);
  const locHeight = locLines.length * V4.location.lineStep;

  const textHeight = Math.max(descHeight, locHeight);
  const verticalPad = 20;
  return Math.max(V4.grid.rowHeight, textHeight + verticalPad);
}

type PlacedRow = {
  row: PurchasesPdfRow;
  rowHeight: number;
  top: number;
  bottom: number;
  imageBytes?: Uint8Array | null;
  continuation?: boolean;
};

function layoutPages(
  rows: PurchasesPdfRow[],
  images: (Uint8Array | null | undefined)[],
  fonts: FontPack,
): PlacedRow[][] {
  const pages: PlacedRow[][] = [];
  let page: PlacedRow[] = [];
  let cursorTop = V4.grid.bodyTop;
  const maxBody = V4.grid.bottom - V4.grid.bodyTop;

  const pushPage = () => {
    if (page.length) pages.push(page);
    page = [];
    cursorTop = V4.grid.bodyTop;
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    let rowHeight = measureRowHeight(row, fonts);
  if (rowHeight > maxBody) rowHeight = maxBody;

    if (cursorTop + rowHeight > V4.grid.bottom && page.length > 0) {
      pushPage();
      rowHeight = Math.min(measureRowHeight(row, fonts), maxBody);
    }

    page.push({
      row,
      rowHeight,
      top: cursorTop,
      bottom: cursorTop + rowHeight,
      imageBytes: images[i],
    });
    cursorTop += rowHeight;
  }
  if (page.length) pages.push(page);
  return pages;
}

function drawRectTop(
  page: PDFPage,
  x: number,
  top: number,
  width: number,
  height: number,
  ink: ReturnType<typeof import("pdf-lib").rgb>,
) {
  page.drawRectangle({
    x,
    y: topToPdf(top, height),
    width,
    height,
    color: ink,
  });
}

function drawTextBaseline(
  page: PDFPage,
  text: string,
  x: number,
  baseline: number,
  size: number,
  fonts: FontPack,
  bold: boolean,
  align: "left" | "center" | "right",
  ink: ReturnType<typeof import("pdf-lib").rgb>,
  maxWidth?: number,
) {
  if (!text) return;
  const font = pickFont(text, fonts, bold);
  let drawX = x;
  const w = widthOf(text, size, fonts, bold);
  if (align === "center") drawX = x - w / 2;
  if (align === "right") drawX = x - w;
  if (maxWidth && w > maxWidth) {
    /* already wrapped */
  }
  page.drawText(text, {
    x: drawX,
    y: baselineToPdf(baseline),
    size,
    font,
    color: ink,
  });
}

function drawDescriptionBlock(
  page: PDFPage,
  row: PurchasesPdfRow,
  centerM: number,
  fonts: FontPack,
  ink: ReturnType<typeof import("pdf-lib").rgb>,
) {
  const d = V4.description;
  type Seg = { text: string; size: number; bold: boolean };
  const segs: Seg[] = [];
  const pushBlock = (
    lines: string[],
    size: number,
    bold: boolean,
  ) => {
    if (!lines.length) return;
    if (segs.length) segs.push({ text: "\0gap", size: d.sectionStep, bold: false });
    for (const l of lines) segs.push({ text: l, size, bold });
  };
  pushBlock(
    wrapText(row.itemName, d.maxWidth, d.name, fonts, true),
    d.name,
    true,
  );
  if (row.specifications) {
    pushBlock(
      wrapText(row.specifications, d.maxWidth, d.spec, fonts, true),
      d.spec,
      true,
    );
  }
  if (row.description) {
    pushBlock(
      wrapText(row.description, d.maxWidth, d.body, fonts, false),
      d.body,
      false,
    );
  }
  const visible = segs.filter((s) => s.text !== "\0gap");
  let span = 0;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!;
    if (s.text === "\0gap") span += s.size - d.lineStep;
    else if (i > 0) span += d.lineStep;
  }
  let y = centerM + d.dy - span / 2;
  for (const s of segs) {
    if (s.text === "\0gap") {
      y += s.size - d.lineStep;
      continue;
    }
    drawTextBaseline(page, s.text, d.x, y, s.size, fonts, s.bold, "left", ink);
    y += d.lineStep;
  }
  void visible;
}

function drawLocationBlock(
  page: PDFPage,
  row: PurchasesPdfRow,
  centerM: number,
  fonts: FontPack,
  ink: ReturnType<typeof import("pdf-lib").rgb>,
) {
  const l = V4.location;
  const lines = wrapLocation(row.location, l.maxWidth, l.size, fonts);
  const span = (lines.length - 1) * l.lineStep;
  let y = centerM + l.dy - span / 2;
  for (const line of lines) {
    drawTextBaseline(page, line, l.x, y, l.size, fonts, false, "left", ink);
    y += l.lineStep;
  }
}

async function embedCover(
  pdfDoc: Awaited<ReturnType<typeof import("pdf-lib").PDFDocument.create>>,
  bytes: Uint8Array,
) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    return pdfDoc.embedPng(bytes);
  }
  return pdfDoc.embedJpg(bytes);
}

function drawPhoto(
  page: PDFPage,
  centerM: number,
  image: Awaited<ReturnType<typeof embedCover>> | null,
) {
  const p = V4.photo;
  const boxTop = centerM + p.dy;
  const boxLeft = p.x;
  if (!image) return;
  const scale = Math.min(p.width / image.width, p.height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  const x = boxLeft + (p.width - w) / 2;
  const yTop = boxTop + (p.height - h) / 2;
  page.drawImage(image, {
    x,
    y: topToPdf(yTop, h),
    width: w,
    height: h,
  });
}

function drawTableChrome(
  page: PDFPage,
  rowBottoms: number[],
  ink: ReturnType<typeof import("pdf-lib").rgb>,
) {
  const g = V4.grid;
  const lastRowBottom =
    rowBottoms.length > 0 ? rowBottoms[rowBottoms.length - 1]! : g.bodyTop;
  for (const x of g.x) {
    drawRectTop(page, x, g.top, g.vertical, lastRowBottom - g.top, ink);
  }
  drawRectTop(page, g.x[0]!, g.top, g.horizontalWidth, g.headerRule, ink);
  drawRectTop(
    page,
    g.x[0]!,
    g.bodyTop - g.headerRule,
    g.horizontalWidth,
    g.headerRule,
    ink,
  );
  for (const bottom of rowBottoms) {
    drawRectTop(page, g.x[0]!, bottom, g.horizontalWidth, g.bodyRule, ink);
  }
}

export async function generateSchedulePdfBytes(input: {
  title: string;
  projectAddress: string;
  rows: PurchasesPdfRow[];
  imageBytes: (Uint8Array | null | undefined)[];
}): Promise<Uint8Array> {
  const { PDFDocument, rgb } = await import("pdf-lib");
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const [lato400, lato700, noto400, noto700, logoPng] = await Promise.all([
    loadAssetBytes("Lato_400Regular.ttf"),
    loadAssetBytes("Lato_700Bold.ttf"),
    loadAssetBytes("NotoSansSC-400.woff"),
    loadAssetBytes("NotoSansSC-700.woff").catch(() =>
      loadAssetBytes("NotoSansSC-400.woff"),
    ),
    loadAssetBytes("starry-homestead.png"),
  ]);

  const embedOpts = { subset: true as const };
  const fonts: FontPack = {
    lato: await pdfDoc.embedFont(new Uint8Array(lato400), embedOpts),
    latoBold: await pdfDoc.embedFont(new Uint8Array(lato700), embedOpts),
    cjk: await pdfDoc.embedFont(new Uint8Array(noto400), embedOpts),
    cjkBold: await pdfDoc.embedFont(new Uint8Array(noto700), embedOpts),
  };

  const ink = rgb(0, 0, 0);
  const logoImage = await pdfDoc.embedPng(new Uint8Array(logoPng));
  const addressLines = wrapText(
    input.projectAddress,
    394,
    V4.address.size,
    fonts,
    true,
  );

  const pagePlans = layoutPages(input.rows, input.imageBytes, fonts);
  const totalPages = pagePlans.length;

  for (let pi = 0; pi < pagePlans.length; pi++) {
    const plan = pagePlans[pi]!;
    const page = pdfDoc.addPage([V4.page.width, V4.page.height]);
    const lastBottom =
      plan.length > 0 ? plan[plan.length - 1]!.bottom : V4.grid.bodyTop;

    page.drawRectangle({
      x: 0,
      y: 0,
      width: V4.page.width,
      height: V4.page.height,
      color: rgb(1, 1, 1),
    });

    page.drawImage(logoImage, {
      x: V4.logo.x,
      y: topToPdf(V4.logo.top, V4.logo.height),
      width: V4.logo.width,
      height: V4.logo.height,
    });

    drawTextBaseline(
      page,
      V4.company.text,
      V4.company.x,
      V4.company.y,
      V4.company.size,
      fonts,
      true,
      V4.company.align,
      ink,
    );
    drawTextBaseline(
      page,
      input.title,
      V4.title.x,
      V4.title.y,
      V4.title.size,
      fonts,
      true,
      V4.title.align,
      ink,
    );

    let addrY = V4.address.y;
    for (const line of addressLines) {
      drawTextBaseline(
        page,
        line,
        V4.address.x,
        addrY,
        V4.address.size,
        fonts,
        true,
        V4.address.align,
        ink,
      );
      addrY += 13;
    }

    const h = V4.headers;
    for (let i = 0; i < h.text.length; i++) {
      drawTextBaseline(
        page,
        h.text[i]!,
        h.x[i]!,
        h.y,
        h.size,
        fonts,
        true,
        h.align[i]! as "left" | "center" | "right",
        ink,
      );
    }

    drawTableChrome(
      page,
      plan.map((p) => p.bottom),
      ink,
    );

    for (const placed of plan) {
      const centerM = placed.top + placed.rowHeight / 2;
      const sn = String(placed.row.serial).padStart(2, "0");
      drawTextBaseline(
        page,
        sn,
        V4.serial.x,
        centerM + V4.serial.dy,
        V4.serial.size,
        fonts,
        true,
        V4.serial.align,
        ink,
      );
      drawTextBaseline(
        page,
        placed.row.quantity,
        V4.quantity.x,
        centerM + V4.quantity.dy,
        V4.quantity.size,
        fonts,
        true,
        V4.quantity.align,
        ink,
      );
      drawDescriptionBlock(page, placed.row, centerM, fonts, ink);
      drawLocationBlock(page, placed.row, centerM, fonts, ink);
      if (placed.imageBytes?.length) {
        try {
          const img = await embedCover(pdfDoc, placed.imageBytes);
          drawPhoto(page, centerM, img);
        } catch {
          /* skip broken image */
        }
      }
    }

    const footerDate = new Date().toLocaleDateString("en-GB", {
      timeZone: "Asia/Singapore",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
    drawTextBaseline(
      page,
      footerDate,
      V4.footer.dateX,
      V4.footer.y,
      V4.footer.dateSize,
      fonts,
      false,
      "left",
      ink,
    );
    drawTextBaseline(
      page,
      "SiteLedger",
      V4.footer.brandX,
      V4.footer.y,
      V4.footer.brandSize,
      fonts,
      false,
      "center",
      ink,
    );
    drawTextBaseline(
      page,
      `Page ${pi + 1} of ${totalPages}`,
      V4.footer.pageX,
      V4.footer.y,
      V4.footer.pageSize,
      fonts,
      true,
      "right",
      ink,
    );
  }

  return new Uint8Array(await pdfDoc.save());
}