import type {
  LightingSpecifications,
  PurchaseCategory,
  PurchaseItem,
} from "@/lib/types";
import { SCHEDULE_TITLES } from "./layout-v4";

export type PurchasesPdfRow = {
  /** 1-based display serial (stable across continuations). */
  serial: number;
  itemName: string;
  specifications: string;
  description: string;
  quantity: string;
  location: string;
};

export function formatLightingSpecsInline(
  specs?: LightingSpecifications | null,
): string {
  if (!specs) return "";
  const watt = (specs.watt || "").trim();
  const colour = (specs.fittingColour || "").trim();
  const temp = (specs.colourTemperature || "").trim();
  let cutOut = (specs.cutOutSize || "").trim();
  if (cutOut && !/^cut-out/i.test(cutOut)) {
    cutOut = `Cut-out ${cutOut}`;
  }
  const parts = [watt, colour, temp, cutOut].filter(Boolean);
  return parts.join("  ·  ");
}

function specificationsForItem(
  category: PurchaseCategory,
  item: PurchaseItem,
): string {
  if (category === "LIGHTING") {
    return formatLightingSpecsInline(item.lightingSpecifications);
  }
  return "";
}

export function mapPurchaseItemsToPdfRows(
  category: PurchaseCategory,
  items: PurchaseItem[],
): PurchasesPdfRow[] {
  return items.map((item, index) => ({
    serial: index + 1,
    itemName: (item.itemName || "").trim(),
    specifications: specificationsForItem(category, item),
    description: item.description ?? "",
    quantity: String(item.quantity ?? 0),
    location: (item.locations || []).filter(Boolean).join(" / "),
  }));
}

export function sanitizePdfFilenamePart(input: string): string {
  const cleaned = input
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "Project";
}

export function pdfFilename(
  category: PurchaseCategory,
  projectAddress: string,
): string {
  const title = SCHEDULE_TITLES[category];
  return `${title} - ${sanitizePdfFilenamePart(projectAddress)}.pdf`;
}