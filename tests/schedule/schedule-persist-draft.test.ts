import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project, ScheduleItem } from "@/lib/types";
import {
  flushScheduleDraft,
  isClientDraftScheduleStageId,
  newClientDraftScheduleStageId,
  schedulePayloadFromProject,
  type ScheduleDraftPayload,
} from "@/lib/schedule-persist-draft";

const updateProject = vi.fn();
const updateScheduleItem = vi.fn();
const createScheduleItem = vi.fn();
const deleteScheduleItem = vi.fn();
const reorderStages = vi.fn();
const setAllBarColors = vi.fn();

vi.mock("@/lib/services/projects", () => ({
  updateProject: (...args: unknown[]) => updateProject(...args),
}));

vi.mock("@/lib/services/schedule", () => ({
  updateScheduleItem: (...args: unknown[]) => updateScheduleItem(...args),
  createScheduleItem: (...args: unknown[]) => createScheduleItem(...args),
  deleteScheduleItem: (...args: unknown[]) => deleteScheduleItem(...args),
  reorderStages: (...args: unknown[]) => reorderStages(...args),
  setAllBarColors: (...args: unknown[]) => setAllBarColors(...args),
}));

function stage(id: string, patch: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id,
    projectId: "p1",
    companyId: "ws1",
    name: `Stage ${id}`,
    source: "custom",
    plannedStartDate: "2026-01-01",
    plannedEndDate: "2026-01-07",
    status: "not_started",
    barColor: "#2563eb",
    clientVisible: true,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...patch,
  };
}

function payload(stages: ScheduleItem[]): ScheduleDraftPayload {
  const project = {
    id: "p1",
    workspaceId: "ws1",
    companyId: "ws1",
    startDate: "2026-01-01",
    contractCompletionDate: "2026-06-01",
    forecastCompletionDate: "2026-06-01",
  } as Project;
  return schedulePayloadFromProject(project, stages);
}

beforeEach(() => {
  vi.clearAllMocks();
  createScheduleItem.mockImplementation(
    async (_pid, input: { name: string }) =>
      stage(`firebase-${input.name}`, { name: input.name }),
  );
});

describe("schedule persist draft", () => {
  it("does not call firebase when draft matches baseline", async () => {
    const stages = [stage("s1"), stage("s2")];
    const baseline = payload(stages);
    const draft = payload(stages.map((s) => ({ ...s })));
    await flushScheduleDraft(baseline, draft);
    expect(updateProject).not.toHaveBeenCalled();
    expect(updateScheduleItem).not.toHaveBeenCalled();
    expect(createScheduleItem).not.toHaveBeenCalled();
    expect(deleteScheduleItem).not.toHaveBeenCalled();
    expect(reorderStages).not.toHaveBeenCalled();
  });

  it("updates only changed stage colour field", async () => {
    const stages = [stage("s1"), stage("s2")];
    const baseline = payload(stages);
    const draft = payload(
      stages.map((s) =>
        s.id === "s1" ? { ...s, barColor: "#dc2626" } : { ...s },
      ),
    );
    await flushScheduleDraft(baseline, draft);
    expect(updateScheduleItem).toHaveBeenCalledTimes(1);
    expect(updateScheduleItem).toHaveBeenCalledWith(
      "p1",
      "s1",
      { barColor: "#dc2626" },
      "ws1",
    );
    expect(setAllBarColors).not.toHaveBeenCalled();
  });

  it("creates draft-only stages and skips create when removed before save", async () => {
    const draftId = newClientDraftScheduleStageId();
    expect(isClientDraftScheduleStageId(draftId)).toBe(true);
    const baseline = payload([stage("s1")]);
    const added = stage(draftId, { name: "New row" });
    const draft = payload([...baseline.stages, added]);
    const result = await flushScheduleDraft(baseline, draft);
    expect(createScheduleItem).toHaveBeenCalledTimes(1);
    expect(deleteScheduleItem).not.toHaveBeenCalled();
    expect(result.stages).toHaveLength(2);
    expect(result.stages[1].id).toMatch(/^firebase-/);

    vi.clearAllMocks();
    const baseline2 = payload([stage("s1")]);
    const draft2 = payload([...baseline2.stages]);
    await flushScheduleDraft(baseline2, draft2);
    expect(createScheduleItem).not.toHaveBeenCalled();
    expect(deleteScheduleItem).not.toHaveBeenCalled();
  });

  it("deletes removed stages", async () => {
    const baseline = payload([stage("s1"), stage("s2")]);
    const draft = payload([stage("s1")]);
    await flushScheduleDraft(baseline, draft);
    expect(deleteScheduleItem).toHaveBeenCalledTimes(1);
    expect(deleteScheduleItem).toHaveBeenCalledWith("p1", "s2", "ws1");
  });

  it("updates project dates only when changed", async () => {
    const stages = [stage("s1")];
    const baseline = payload(stages);
    const draft = {
      ...baseline,
      contractCompletionDate: "2026-07-01",
      forecastCompletionDate: "2026-07-01",
    };
    updateProject.mockResolvedValue({ id: "p1" });
    await flushScheduleDraft(baseline, draft);
    expect(updateProject).toHaveBeenCalledTimes(1);
    expect(updateScheduleItem).not.toHaveBeenCalled();
  });
});