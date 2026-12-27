"use client";

import { getProjectDisplayName } from "@/lib/utils";
import type { Project, ScheduleItem } from "@/lib/types";
import { loadPdfFontAssets } from "@/lib/pdf-shared/load-pdf-font-assets";
import { openPdfPreview, singaporePrintDate } from "@/lib/pdf-shared/open-pdf-preview";
import { buildWorkScheduleTimeline } from "./build-schedule-timeline";
import { workScheduleFilename } from "./filenames";

export async function printWorkSchedulePdf(input: {
  project: Project;
  stages: ScheduleItem[];
}): Promise<void> {
  if (!input.stages.length) {
    throw new Error("No stages to print.");
  }
  const timeline = buildWorkScheduleTimeline(input.project, input.stages);
  const assets = await loadPdfFontAssets();
  const { schedulePDF } = await import("./pdf");
  const bytes = await schedulePDF(
    assets,
    {
      address: getProjectDisplayName(input.project),
      printed: singaporePrintDate(),
    },
    timeline,
  );
  openPdfPreview(bytes, workScheduleFilename(getProjectDisplayName(input.project)));
}