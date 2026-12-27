import { describe, expect, it } from "vitest";
import type { Project } from "@/lib/types";
import {
  buildProjectSettingsPatch,
  projectToSettingsForm,
} from "@/lib/project-settings-save";

function baseProject(): Project {
  return {
    id: "p1",
    workspaceId: "ws1",
    companyId: "ws1",
    clientName: "Acme",
    address: "1 Main St",
    manager: "Pat",
    managerName: "Pat",
    status: "in_progress",
    forecastStatus: "on_track",
    contractCompletionDate: "2026-06-01",
    forecastCompletionDate: "2026-06-01",
    internalNotes: "Note",
    allowStaffPublish: true,
    allowClientDownload: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as Project;
}

describe("buildProjectSettingsPatch", () => {
  it("returns null when form matches project", () => {
    const project = baseProject();
    const form = projectToSettingsForm(project);
    expect(buildProjectSettingsPatch(project, form)).toBeNull();
  });

  it("includes only changed fields", () => {
    const project = baseProject();
    const form = {
      ...projectToSettingsForm(project),
      address: "2 New St",
    };
    expect(buildProjectSettingsPatch(project, form)).toEqual({
      address: "2 New St",
    });
  });
});