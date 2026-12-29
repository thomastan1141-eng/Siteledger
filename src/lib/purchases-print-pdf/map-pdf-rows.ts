import {
  calcPurchaseTotals,
  formatPurchaseRmb,
  formatPurchaseSgd,
} from "@/lib/money";
import {
  purchaseCategoryShowsRmbColumns,
  resolvePurchaseCostBreakdown,
} from "@/lib/services/purchases";
import type {
  LightingSpecifications,
  PurchaseCategory,
  PurchaseItem,
} from "@/lib/types";
import { DEFAULT_RMB_TO_SGD_RATE } from "@/lib/types";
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

function publicSellingNote(
  item: PurchaseItem,
  rmbToSgdRate: number,
): string {
  const totals = calcPurchaseTotals({
    currency: item.currency,
    quantity: item.quantity,
    unitPriceRMB: item.unitPriceRMB,
    unitPriceSGD: item.unitPriceSGD,
    rmbToSgdRate,
    gstEnabled: item.gstEnabled,
  });
  const lines = [`Total SGD: ${formatPurchaseSgd(totals.totalSGD)}`];
  if (item.currency === "SGD" && item.gstEnabled) {
    lines.push(
      `GST on unit price total: ${formatPurchaseSgd(totals.publicGstAmount ?? 0)}`,
    );
  }
  return lines.join("\n");
}

function procurementNote(
  item: PurchaseItem,
  options: {
    includePrivateCost?: boolean;
    rmbToSgdRate: number;
    showRmbColumns: boolean;
  },
): string {
  if (!options.includePrivateCost) return "";
  const breakdown = resolvePurchaseCostBreakdown(item, options.rmbToSgdRate);
  if (!breakdown) return "";
  const parts = [
    `Procurement cost SGD (excl. GST): ${formatPurchaseSgd(breakdown.baseCostSgd)}`,
    item.currency === "SGD"
      ? `GST: ${formatPurchaseSgd(breakdown.gstAmount)}`
      : "GST: —",
    `Total cost SGD (incl. GST): ${formatPurchaseSgd(breakdown.totalCostSgd)}`,
  ];
  if (options.showRmbColumns) {
    parts.unshift(
      `Total cost RMB: ${formatPurchaseRmb(breakdown.totalCostRmb)}`,
    );
  }
  return parts.join("\n");
}

export function mapPurchaseItemsToPdfRows(
  category: PurchaseCategory,
  items: PurchaseItem[],
  options?: {
    includePrivateCost?: boolean;
    rmbToSgdRate?: number;
  },
): PurchasesPdfRow[] {
  const rate = options?.rmbToSgdRate ?? DEFAULT_RMB_TO_SGD_RATE;
  const showRmbColumns = purchaseCategoryShowsRmbColumns(category);
  const includePrivateCost = options?.includePrivateCost === true;
  return items.map((item, index) => {
    const sellingNote = publicSellingNote(item, rate);
    const costNote = procurementNote(item, {
      includePrivateCost,
      rmbToSgdRate: rate,
      showRmbColumns,
    });
    const baseDescription = item.description ?? "";
    const description = [baseDescription, sellingNote, costNote]
      .filter(Boolean)
      .join("\n\n");
    return {
      serial: index + 1,
      itemName: (item.itemName || "").trim(),
      specifications: specificationsForItem(category, item),
      description,
      quantity: String(item.quantity ?? 0),
      location: (item.locations || []).filter(Boolean).join(" / "),
    };
  });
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