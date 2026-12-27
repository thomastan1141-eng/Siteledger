import {
  compactCalendarHtml,
  sanitizeCalendarHtml,
} from "@/lib/calendar-rich-text";
import type { DailyPlanCellFormat } from "@/lib/types";
import type { Cell, Run } from "./pdf";

function normalizeHex(color: string | null | undefined): string | undefined {
  if (!color) return undefined;
  const c = color.trim();
  if (/^#[0-9a-f]{6}$/i.test(c)) return c.toUpperCase();
  if (/^[0-9a-f]{6}$/i.test(c)) return `#${c.toUpperCase()}`;
  return undefined;
}

function cssPxToPt(px: string): number | undefined {
  const m = px.trim().match(/^([\d.]+)\s*px$/i);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return n * 0.75;
}

function ptFromCellFormat(format: DailyPlanCellFormat): number {
  const px = format.fontSize ?? 12;
  return px * 0.75;
}

type RunStyle = {
  pt: number;
  bold: boolean;
  color: string;
  background?: string;
};

function parseInlineStyle(style: string, base: RunStyle): RunStyle {
  const out = { ...base };
  for (const part of style.split(";")) {
    const [rawKey, ...rest] = part.split(":");
    const key = rawKey?.trim().toLowerCase();
    const val = rest.join(":").trim();
    if (!key || !val) continue;
    if (key === "color") {
      const hex = normalizeHex(val);
      if (hex) out.color = hex;
    }
    if (key === "background-color") {
      const hex = normalizeHex(val);
      if (hex) out.background = hex;
    }
    if (key === "font-size") {
      const fromPx = cssPxToPt(val);
      if (fromPx) out.pt = fromPx;
      else {
        const n = Number(val);
        if (Number.isFinite(n) && n > 0) out.pt = n;
      }
    }
    if (key === "font-weight" && (val === "bold" || Number(val) >= 600)) {
      out.bold = true;
    }
  }
  return out;
}

function pushRun(runs: Run[], text: string, style: RunStyle) {
  if (!text) return;
  const prev = runs.at(-1);
  if (
    prev &&
    prev.pt === style.pt &&
    Boolean(prev.bold) === style.bold &&
    (prev.color ?? "#000000") === style.color &&
    prev.background === style.background
  ) {
    prev.text += text;
    return;
  }
  runs.push({
    text,
    pt: style.pt,
    bold: style.bold,
    color: style.color,
    background: style.background,
  });
}

function walkNodes(
  node: Node,
  runs: Run[],
  style: RunStyle,
  blockBoundary: boolean,
): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const t = node.textContent ?? "";
    if (t) pushRun(runs, t, style);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;
  const tag = el.tagName;
  if (tag === "BR") {
    pushRun(runs, "\n", style);
    return;
  }
  let nextStyle = style;
  if (tag === "B" || tag === "STRONG") nextStyle = { ...style, bold: true };
  if (tag === "SPAN" || tag === "FONT") {
    nextStyle = parseInlineStyle(el.getAttribute("style") || "", {
      ...style,
      color:
        normalizeHex(el.getAttribute("color") || undefined) ?? style.color,
    });
  }
  if ((tag === "DIV" || tag === "P") && blockBoundary) {
    pushRun(runs, "\n", style);
  }
  const children = [...el.childNodes];
  children.forEach((child, i) => {
    walkNodes(child, runs, nextStyle, tag === "DIV" || tag === "P");
    if ((tag === "DIV" || tag === "P") && i < children.length - 1) {
      /* child blocks add their own breaks */
    }
  });
  if ((tag === "DIV" || tag === "P") && el.nextSibling) {
    pushRun(runs, "\n", style);
  }
}

export function htmlToPdfCell(
  html: string,
  format: DailyPlanCellFormat,
  options?: { compact?: boolean },
): Cell {
  const basePt = ptFromCellFormat(format);
  const align = format.textAlign ?? "left";
  const cellBg = normalizeHex(format.fillColor);
  const cleaned =
    options?.compact !== false
      ? compactCalendarHtml(html)
      : sanitizeCalendarHtml(html);
  if (!cleaned) {
    return {
      runs: [],
      align,
      background: cellBg,
    };
  }
  if (typeof document === "undefined") {
    return {
      runs: [{ text: cleaned.replace(/<[^>]+>/g, ""), pt: basePt }],
      align,
      background: cellBg,
    };
  }
  const host = document.createElement("div");
  host.innerHTML = cleaned;
  const runs: Run[] = [];
  const baseStyle: RunStyle = {
    pt: basePt,
    bold: false,
    color: "#000000",
  };
  for (const child of [...host.childNodes]) {
    walkNodes(child, runs, baseStyle, false);
  }
  const trimmed = runs
    .map((r) => ({ ...r, text: r.text.replace(/\r/g, "") }))
    .filter((r) => r.text.length > 0);
  return {
    runs: trimmed,
    align,
    background: cellBg,
  };
}