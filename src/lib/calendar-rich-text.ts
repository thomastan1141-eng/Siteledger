import { DEFAULT_WORK_ITEM_COLOR } from "@/lib/constants";
import type { DailyPlan, DailyPlanCellFormat, DailyPlanWorkItem } from "@/lib/types";

const ALLOWED_STYLE_PROPS = new Set([
  "color",
  "font-size",
  "font-weight",
  "background-color",
  "text-align",
]);

const BLOCK_TAGS = new Set(["DIV", "P", "BR"]);

function escapeText(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Legacy items → HTML for inline editor. */
export function itemsToContentHtml(items: DailyPlanWorkItem[]): string {
  if (!items.length) return "";
  return items
    .map((item) => {
      const color = item.color || DEFAULT_WORK_ITEM_COLOR;
      const text = escapeText(item.workText || "");
      if (!text) return "";
      return `<span style="color:${color}">${text}</span>`;
    })
    .filter(Boolean)
    .join("<br/>");
}

export function planContentHtml(plan: DailyPlan | null | undefined): string {
  if (!plan) return "";
  if (plan.contentHtml?.trim()) return plan.contentHtml;
  if (plan.items?.length) return itemsToContentHtml(plan.items);
  if (plan.note?.trim()) return escapeText(plan.note);
  return "";
}

/** Excel-style month calendar cells — never resurrect legacy note-only rows. */
export function calendarCellContentHtml(plan: DailyPlan | null | undefined): string {
  if (!plan) return "";
  if (plan.contentHtml?.trim()) return plan.contentHtml;
  if (plan.items?.length) return itemsToContentHtml(plan.items);
  return "";
}

export function htmlToPlainText(html: string) {
  if (!html) return "";
  if (typeof document === "undefined") {
    return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
  const div = document.createElement("div");
  div.innerHTML = sanitizeCalendarHtml(html);
  return (div.textContent || div.innerText || "").trim();
}

/** Best-effort legacy items for client list views. */
export function htmlToLegacyItems(html: string): DailyPlanWorkItem[] {
  const plain = htmlToPlainText(html);
  if (!plain) return [];
  return plain
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((workText) => ({ workText, color: DEFAULT_WORK_ITEM_COLOR }));
}

export function planDisplaySummary(plan: DailyPlan): string {
  const fromHtml = htmlToPlainText(plan.contentHtml || "");
  if (fromHtml) return fromHtml.replace(/\n/g, " · ");
  if (plan.items?.length) {
    return plan.items.map((i) => i.workText).join(" · ");
  }
  return plan.note || "";
}

function cleanStyle(style: string) {
  const parts = style
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  const kept: string[] = [];
  for (const part of parts) {
    const [rawKey, ...rest] = part.split(":");
    const key = rawKey?.trim().toLowerCase();
    if (!key || !ALLOWED_STYLE_PROPS.has(key)) continue;
    const val = rest.join(":").trim();
    if (!val) continue;
    kept.push(`${key}: ${val}`);
  }
  return kept.join("; ");
}

/** Client-side sanitizer for contentEditable HTML. */
export function sanitizeCalendarHtml(dirty: string): string {
  if (!dirty) return "";
  if (typeof document === "undefined") return dirty;

  const template = document.createElement("template");
  template.innerHTML = dirty;

  function walk(node: Node): void {
    const children = [...node.childNodes];
    for (const child of children) {
      if (child.nodeType === Node.TEXT_NODE) continue;
      if (child.nodeType !== Node.ELEMENT_NODE) {
        child.remove();
        continue;
      }
      const el = child as HTMLElement;
      const tag = el.tagName;
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "IFRAME" || tag === "OBJECT") {
        el.remove();
        continue;
      }
      if (BLOCK_TAGS.has(tag) && tag !== "BR") {
        el.removeAttribute("class");
        for (const attr of [...el.attributes]) {
          if (attr.name !== "style") el.removeAttribute(attr.name);
        }
        const style = cleanStyle(el.getAttribute("style") || "");
        if (style) el.setAttribute("style", style);
        else el.removeAttribute("style");
        walk(el);
        continue;
      }
      if (tag === "FONT") {
        const color = el.getAttribute("color");
        const span = document.createElement("span");
        if (color) span.setAttribute("style", `color: ${color}`);
        while (el.firstChild) {
          span.appendChild(el.firstChild);
        }
        el.replaceWith(span);
        walk(span);
        continue;
      }
      if (tag === "SPAN" || tag === "B" || tag === "STRONG" || tag === "I" || tag === "EM") {
        el.removeAttribute("class");
        for (const attr of [...el.attributes]) {
          if (attr.name !== "style") el.removeAttribute(attr.name);
        }
        const style = cleanStyle(el.getAttribute("style") || "");
        if (style) el.setAttribute("style", style);
        else el.removeAttribute("style");
        walk(el);
        continue;
      }
      if (tag === "BR") {
        continue;
      }
      // unwrap unknown tags
      while (el.firstChild) {
        el.parentNode?.insertBefore(el.firstChild, el);
      }
      el.remove();
    }
  }

  walk(template.content);
  return template.innerHTML;
}

/**
 * Normalize pasted / merged HTML so content sits flush under the date number —
 * no leading/trailing blank lines or block-element vertical gaps.
 */
export function compactCalendarHtml(dirty: string): string {
  const sanitized = sanitizeCalendarHtml(dirty);
  if (!sanitized) return "";
  if (typeof document === "undefined") {
    return sanitized
      .replace(/^(<br\s*\/?>)+/gi, "")
      .replace(/(<br\s*\/?>)+$/gi, "");
  }

  const host = document.createElement("div");
  host.innerHTML = sanitized;

  function inlineNode(node: Node, out: string[]): void {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.textContent || "";
      if (t) out.push(escapeText(t));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;
    if (tag === "BR") {
      out.push("<br/>");
      return;
    }
    if (tag === "DIV" || tag === "P") {
      const inner: string[] = [];
      for (const child of [...el.childNodes]) inlineNode(child, inner);
      const chunk = inner.join("");
      if (chunk) out.push(chunk);
      if (el.nextSibling) out.push("<br/>");
      return;
    }
    if (tag === "SPAN" || tag === "B" || tag === "STRONG" || tag === "I" || tag === "EM") {
      const style = cleanStyle(el.getAttribute("style") || "");
      const inner: string[] = [];
      for (const child of [...el.childNodes]) inlineNode(child, inner);
      const body = inner.join("");
      if (!body) return;
      if (style) out.push(`<span style="${style}">${body}</span>`);
      else out.push(body);
      return;
    }
    for (const child of [...el.childNodes]) inlineNode(child, out);
  }

  const parts: string[] = [];
  for (const child of [...host.childNodes]) inlineNode(child, parts);
  let html = parts.join("");
  html = html.replace(/^(<br\s*\/?>)+/gi, "").replace(/(<br\s*\/?>)+$/gi, "");
  return sanitizeCalendarHtml(html);
}

export function normalizeCellFormat(
  format?: DailyPlanCellFormat | null,
): DailyPlanCellFormat {
  return {
    fillColor: format?.fillColor || null,
    textAlign: format?.textAlign || "left",
    fontSize: format?.fontSize || 12,
  };
}

export type CellStyle = {
  textAlign?: "left" | "center" | "right";
  fontSize?: string;
  backgroundColor?: string;
};

export function cellFormatToCss(format?: DailyPlanCellFormat | null): CellStyle {
  const f = normalizeCellFormat(format);
  return {
    textAlign: f.textAlign,
    fontSize: f.fontSize ? `${f.fontSize}px` : undefined,
    backgroundColor: f.fillColor || undefined,
  };
}