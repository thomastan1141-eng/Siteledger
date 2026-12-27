"use client";

import { loadPdfFontAssets } from "@/lib/pdf-shared/load-pdf-font-assets";
import { openPdfPreview, singaporePrintDate } from "@/lib/pdf-shared/open-pdf-preview";
import type { Project } from "@/lib/types";
import { getProjectDisplayName } from "@/lib/utils";
import { workCalendarFilename } from "./filenames";
import type { Month } from "./pdf";

export type WorkCalendarPrintProject = Pick<Project, "address" | "name">;

export async function printWorkCalendarPdf(input: {
  project: WorkCalendarPrintProject;
  months: Month[];
}): Promise<void> {
  if (!input.months.length) {
    throw new Error("Select at least one month.");
  }
  const assets = await loadPdfFontAssets();
  const { calendarPDF } = await import("./pdf");
  const address = getProjectDisplayName(input.project);
  const keys = input.months.map((m) => m.key);
  const bytes = await calendarPDF(
    assets,
    { address, printed: singaporePrintDate() },
    input.months,
  );
  openPdfPreview(bytes, workCalendarFilename(address, keys));
}