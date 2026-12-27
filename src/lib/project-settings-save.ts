import type { ProjectInput } from "@/lib/services/projects";
import type { ForecastStatus, Project, ProjectStatus } from "@/lib/types";
import { getProjectManagerName } from "@/lib/utils";

export type ProjectSettingsFormState = {
  clientName: string;
  manager: string;
  address: string;
  forecastCompletionDate: string;
  contractCompletionDate: string;
  status: ProjectStatus;
  forecastStatus: ForecastStatus;
  internalNotes: string;
  allowStaffPublish: boolean;
  allowClientDownload: boolean;
};

export function projectToSettingsForm(project: Project): ProjectSettingsFormState {
  return {
    clientName: project.clientName || "",
    manager: getProjectManagerName(project),
    address: project.address || "",
    forecastCompletionDate: project.forecastCompletionDate || "",
    contractCompletionDate: project.contractCompletionDate || "",
    status: project.status,
    forecastStatus: project.forecastStatus,
    internalNotes: project.internalNotes || "",
    allowStaffPublish: project.allowStaffPublish,
    allowClientDownload: project.allowClientDownload,
  };
}

function normalizedForm(
  form: ProjectSettingsFormState,
): ProjectSettingsFormState {
  return {
    ...form,
    clientName: form.clientName.trim(),
    manager: form.manager.trim(),
    address: form.address.trim(),
    internalNotes: form.internalNotes.trim(),
  };
}

/** Returns `null` when nothing changed. */
export function buildProjectSettingsPatch(
  project: Project,
  form: ProjectSettingsFormState,
): (Partial<ProjectInput> & { forecastStatus?: ForecastStatus }) | null {
  const next = normalizedForm(form);
  const base = normalizedForm(projectToSettingsForm(project));
  const patch: Partial<ProjectInput> & { forecastStatus?: ForecastStatus } =
    {};

  if (next.clientName !== base.clientName) {
    patch.clientName = next.clientName;
  }
  if (next.manager !== base.manager) {
    patch.manager = next.manager;
  }
  if (next.address !== base.address) {
    patch.address = next.address;
  }
  if (next.contractCompletionDate !== base.contractCompletionDate) {
    patch.contractCompletionDate = next.contractCompletionDate || null;
  }
  if (next.forecastCompletionDate !== base.forecastCompletionDate) {
    patch.forecastCompletionDate = next.forecastCompletionDate || null;
  }
  if (next.status !== base.status) {
    patch.status = next.status;
  }
  if (next.forecastStatus !== base.forecastStatus) {
    patch.forecastStatus = next.forecastStatus;
  }
  if (next.internalNotes !== base.internalNotes) {
    patch.internalNotes = next.internalNotes;
  }
  if (next.allowStaffPublish !== base.allowStaffPublish) {
    patch.allowStaffPublish = next.allowStaffPublish;
  }
  if (next.allowClientDownload !== base.allowClientDownload) {
    patch.allowClientDownload = next.allowClientDownload;
  }

  return Object.keys(patch).length === 0 ? null : patch;
}