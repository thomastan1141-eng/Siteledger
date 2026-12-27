import { DEFAULT_STAGE_BAR_COLOR } from "@/lib/constants";
import type { Project, ScheduleItem } from "@/lib/types";
import {
  dateKeyFromWeekEnd,
  dateKeyFromWeekIndex,
  formatDate,
  getTimelineOrigin,
  getTimelineWeekCount,
  weekIndexFromOrigin,
} from "@/lib/utils";
import type { Stage, Timeline } from "./pdf";

function hexColor(stage: ScheduleItem): string {
  const raw = (stage.barColor || DEFAULT_STAGE_BAR_COLOR).trim();
  if (/^#[0-9a-f]{6}$/i.test(raw)) return raw.toUpperCase();
  if (/^[0-9a-f]{6}$/i.test(raw)) return `#${raw.toUpperCase()}`;
  return DEFAULT_STAGE_BAR_COLOR;
}

function stageWeekRange(
  origin: string,
  stage: ScheduleItem,
  weekCount: number,
): { from: number | null; to: number | null } {
  const hasDates = Boolean(
    stage.plannedStartDate ||
      stage.plannedEndDate ||
      stage.actualStartDate ||
      stage.actualEndDate,
  );
  if (!hasDates) return { from: null, to: null };

  const start =
    weekIndexFromOrigin(origin, stage.plannedStartDate, weekCount) ??
    weekIndexFromOrigin(origin, stage.actualStartDate, weekCount) ??
    0;
  const endRaw =
    weekIndexFromOrigin(origin, stage.plannedEndDate, weekCount) ??
    weekIndexFromOrigin(origin, stage.actualEndDate, weekCount) ??
    start;
  return { from: start, to: Math.max(start, endRaw) };
}

export function buildWorkScheduleTimeline(
  project: Project,
  stages: ScheduleItem[],
): Timeline {
  const origin = getTimelineOrigin(project, stages);
  const weekCount = getTimelineWeekCount(project, stages);
  const weeks = Array.from({ length: weekCount }, (_, i) => {
    const a = formatDate(dateKeyFromWeekIndex(origin, i, weekCount), "d MMM");
    const b = formatDate(dateKeyFromWeekEnd(origin, i, weekCount), "d MMM");
    return `${a} – ${b}`;
  });

  const commence = project.startDate
    ? formatDate(project.startDate, "d MMM yyyy")
    : formatDate(origin, "d MMM yyyy");
  const handover = formatDate(
    project.contractCompletionDate ||
      project.forecastCompletionDate ||
      project.startDate,
    "d MMM yyyy",
  );

  const timelineStages: Stage[] = stages.map((stage) => {
    const { from, to } = stageWeekRange(origin, stage, weekCount);
    return {
      name: (stage.name || "").trim() || "Untitled stage",
      from,
      to,
      color: hexColor(stage),
    };
  });

  if (!weeks.length) throw new Error("No timeline weeks to print.");

  return {
    commence,
    handover,
    weeks,
    stages: timelineStages,
  };
}