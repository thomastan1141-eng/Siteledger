import { updateProject } from "@/lib/services/projects";
import {
  createScheduleItem,
  deleteScheduleItem,
  reorderStages,
  setAllBarColors,
  updateScheduleItem,
  type ScheduleInput,
} from "@/lib/services/schedule";
import type { Project, ScheduleItem } from "@/lib/types";

export type ScheduleDraftPayload = {
  projectId: string;
  workspaceId: string;
  startDate: string;
  contractCompletionDate: string;
  forecastCompletionDate: string;
  stages: ScheduleItem[];
};

const CLIENT_DRAFT_STAGE_PREFIX = "draft-schedule:";

export function isClientDraftScheduleStageId(id: string) {
  return id.startsWith(CLIENT_DRAFT_STAGE_PREFIX);
}

export function newClientDraftScheduleStageId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return `${CLIENT_DRAFT_STAGE_PREFIX}${crypto.randomUUID()}`;
  }
  return `${CLIENT_DRAFT_STAGE_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function stagePatch(
  before: ScheduleItem,
  after: ScheduleItem,
): Partial<ScheduleInput> & { name?: string } {
  const patch: Partial<ScheduleInput> & { name?: string } = {};
  if (after.name !== before.name) {
    patch.name = after.name;
    patch.source = after.source;
  }
  if (after.barColor !== before.barColor) patch.barColor = after.barColor;
  if (after.plannedStartDate !== before.plannedStartDate) {
    patch.plannedStartDate = after.plannedStartDate;
  }
  if (after.plannedEndDate !== before.plannedEndDate) {
    patch.plannedEndDate = after.plannedEndDate;
  }
  if (after.actualStartDate !== before.actualStartDate) {
    patch.actualStartDate = after.actualStartDate;
  }
  if (after.actualEndDate !== before.actualEndDate) {
    patch.actualEndDate = after.actualEndDate;
  }
  if (after.status !== before.status) patch.status = after.status;
  if (after.categoryId !== before.categoryId) {
    patch.categoryId = after.categoryId;
  }
  return patch;
}

function stageCreateInput(
  stage: ScheduleItem,
  sortOrder: number,
): ScheduleInput {
  return {
    name: stage.name,
    source: stage.source,
    categoryId: stage.categoryId,
    plannedStartDate: stage.plannedStartDate,
    plannedEndDate: stage.plannedEndDate,
    actualStartDate: stage.actualStartDate,
    actualEndDate: stage.actualEndDate,
    reminderDate: stage.reminderDate,
    status: stage.status,
    barColor: stage.barColor,
    clientVisible: stage.clientVisible,
    internalNotes: stage.internalNotes,
    sortOrder,
    workspaceId: stage.companyId,
  };
}

export type FlushScheduleDraftResult = {
  project: Project | null;
  stages: ScheduleItem[];
};

export async function flushScheduleDraft(
  baseline: ScheduleDraftPayload,
  draft: ScheduleDraftPayload,
): Promise<FlushScheduleDraftResult> {
  const { projectId, workspaceId } = draft;
  let updatedProject: Project | null = null;

  if (
    draft.startDate !== baseline.startDate ||
    draft.contractCompletionDate !== baseline.contractCompletionDate ||
    draft.forecastCompletionDate !== baseline.forecastCompletionDate
  ) {
    updatedProject = await updateProject(
      projectId,
      {
        startDate: draft.startDate || null,
        contractCompletionDate: draft.contractCompletionDate || null,
        forecastCompletionDate:
          draft.forecastCompletionDate ||
          draft.contractCompletionDate ||
          null,
      },
      workspaceId,
    );
  }

  const draftIdSet = new Set(draft.stages.map((s) => s.id));
  const baseById = new Map(baseline.stages.map((s) => [s.id, s]));

  for (const before of baseline.stages) {
    if (draftIdSet.has(before.id)) continue;
    await deleteScheduleItem(projectId, before.id, workspaceId);
  }

  const idMap = new Map<string, string>();
  const resolvedStages: ScheduleItem[] = [];

  for (let i = 0; i < draft.stages.length; i += 1) {
    const stage = draft.stages[i];
    if (isClientDraftScheduleStageId(stage.id)) {
      const created = await createScheduleItem(
        projectId,
        stageCreateInput(stage, i),
        workspaceId,
      );
      idMap.set(stage.id, created.id);
      resolvedStages.push({ ...created, sortOrder: i });
      continue;
    }
    resolvedStages.push(stage);
  }

  for (const stage of resolvedStages) {
    const before = baseById.get(stage.id);
    if (!before || isClientDraftScheduleStageId(stage.id)) continue;
    const patch = stagePatch(before, stage);
    if (Object.keys(patch).length === 0) continue;
    await updateScheduleItem(projectId, stage.id, patch, workspaceId);
  }

  const resolveId = (id: string) => idMap.get(id) ?? id;
  const baseOrder = baseline.stages.map((s) => resolveId(s.id)).join(",");
  const draftOrder = resolvedStages.map((s) => s.id).join(",");
  if (baseOrder !== draftOrder && resolvedStages.length > 0) {
    await reorderStages(
      projectId,
      resolvedStages.map((s) => s.id),
      workspaceId,
    );
  }

  const colorGroups = new Map<string, string[]>();
  for (const stage of resolvedStages) {
    const before = baseById.get(stage.id);
    if (!before || before.barColor === stage.barColor) continue;
    const key = stage.barColor || "";
    const list = colorGroups.get(key) || [];
    list.push(stage.id);
    colorGroups.set(key, list);
  }
  for (const [barColor, ids] of colorGroups) {
    if (ids.length > 1) {
      await setAllBarColors(projectId, ids, barColor, workspaceId);
    }
  }

  return { project: updatedProject, stages: resolvedStages };
}

export function schedulePayloadFromProject(
  project: Project,
  stages: ScheduleItem[],
): ScheduleDraftPayload {
  const workspaceId = project.workspaceId || project.companyId || "";
  return {
    projectId: project.id,
    workspaceId,
    startDate: project.startDate || "",
    contractCompletionDate: project.contractCompletionDate || "",
    forecastCompletionDate: project.forecastCompletionDate || "",
    stages: stages.map((s) => ({ ...s })),
  };
}