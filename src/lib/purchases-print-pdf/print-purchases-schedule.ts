"use client";

import type { Project, PurchaseCategory, PurchaseItem } from "@/lib/types";
import { getProjectDisplayName } from "@/lib/utils";
import { SCHEDULE_TITLES } from "./layout-v4";
import { generateSchedulePdfBytes } from "./generate-schedule-pdf";
import { loadAllCoverImages } from "./load-cover-images";
import {
  mapPurchaseItemsToPdfRows,
  pdfFilename,
} from "./map-pdf-rows";

export type PrintPurchasesPdfInput = {
  category: PurchaseCategory;
  project: Project;
  items: PurchaseItem[];
  includePrivateCost?: boolean;
  rmbToSgdRate?: number;
  /** Return true to continue without failed images; false to abort. */
  onImageFailures?: (serials: number[]) => Promise<boolean>;
};

export async function printPurchasesSchedulePdf(
  input: PrintPurchasesPdfInput,
): Promise<void> {
  if (!input.items.length) {
    throw new Error("No items in this category to print.");
  }

  const rows = mapPurchaseItemsToPdfRows(input.category, input.items, {
    includePrivateCost: input.includePrivateCost,
    rmbToSgdRate: input.rmbToSgdRate,
  });
  const coverLoads = await loadAllCoverImages(input.items);
  const failedSerials = coverLoads
    .filter((r) => {
      const item = input.items[r.serial - 1];
      const hasSource = Boolean(
        item?.coverImageUrl || item?.photos?.length,
      );
      return hasSource && !r.bytes?.length;
    })
    .map((r) => r.serial);

  if (failedSerials.length) {
    const list = failedSerials.map((s) => String(s).padStart(2, "0")).join(", ");
  const cont =
      (await input.onImageFailures?.(failedSerials)) ??
      window.confirm(
        `Cover photo could not be loaded for item(s): ${list}. Continue without these images?`,
      );
    if (!cont) throw new Error("PDF generation cancelled.");
  }

  const imageBytes = coverLoads.map((r) => r.bytes);
  const title = SCHEDULE_TITLES[input.category];
  const projectAddress = getProjectDisplayName(input.project);

  const bytes = await generateSchedulePdfBytes({
    title,
    projectAddress,
    rows,
    imageBytes,
  });

  const blob = new Blob([Uint8Array.from(bytes)], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const filename = pdfFilename(input.category, projectAddress);

  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (!opened) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
}