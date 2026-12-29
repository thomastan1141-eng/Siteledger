"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  SiteField,
  SiteInput,
  SiteSection,
} from "@/components/progress/primitives";
import { MonthWorkCalendar } from "@/components/progress/month-calendar";
import { WeekTimeline } from "@/components/progress/week-timeline";
import { SiteSaveButton } from "@/components/ui/site-save-button";
import { useInlineSaveFeedback } from "@/components/ui/inline-save-feedback";
import { usePersistedDraft } from "@/lib/hooks/use-persisted-draft";
import {
  flushScheduleDraft,
  schedulePayloadFromProject,
  type ScheduleDraftPayload,
} from "@/lib/schedule-persist-draft";
import { invalidateScopedPrefix } from "@/lib/cache/scoped-fetch";
import { patchProjectOverviewBundle } from "@/lib/cache/project-overview-cache";
import type { Project, ScheduleItem } from "@/lib/types";
import { summarizeSchedule } from "@/lib/services/schedule";

type Props = {
  uid: string;
  project: Project;
  setProject: (p: Project) => void;
  schedule: ScheduleItem[];
  setSchedule: (s: ScheduleItem[]) => void;
  summary: ReturnType<typeof summarizeSchedule>;
  canEditSchedule: boolean;
  canEditSettings: boolean;
  isClientMember: boolean;
};

export function ProjectScheduleSection({
  uid,
  project,
  setProject,
  schedule,
  setSchedule,
  summary,
  canEditSchedule,
  canEditSettings,
  isClientMember,
}: Props) {
  const saveFeedback = useInlineSaveFeedback();
  const baselineRef = useRef<ScheduleDraftPayload | null>(null);
  const [schedulePrintBusy, setSchedulePrintBusy] = useState(false);

  const projectRef = useRef(project);
  projectRef.current = project;
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;

  const saveSchedule = useCallback(
    async (draft: ScheduleDraftPayload) => {
      const p = projectRef.current;
      const baseline =
        baselineRef.current ??
        schedulePayloadFromProject(p, scheduleRef.current);
      const { project: updated, stages: resolvedStages } =
        await flushScheduleDraft(baseline, draft);
      if (updated) {
        setProject(updated);
      } else if (
        draft.startDate !== baseline.startDate ||
        draft.contractCompletionDate !== baseline.contractCompletionDate
      ) {
        setProject({
          ...p,
          startDate: draft.startDate,
          contractCompletionDate: draft.contractCompletionDate,
          forecastCompletionDate: draft.forecastCompletionDate,
        });
      }
      draft.stages = resolvedStages;
      setSchedule(resolvedStages);
      baselineRef.current = {
        ...draft,
        stages: resolvedStages.map((s) => ({ ...s })),
      };
      const ws = draft.workspaceId;
      invalidateScopedPrefix(uid, `schedule:${p.id}:${ws}:`);
      invalidateScopedPrefix(uid, `resolve:${p.id}:`);
      patchProjectOverviewBundle(uid, p.id, { schedule: resolvedStages });
    },
    [setProject, setSchedule, uid],
  );

  const {
    saveUiState,
    setBaseline,
    updateDraft,
    manualSave,
    flushPending,
    isDirty,
  } = usePersistedDraft<ScheduleDraftPayload>({
    enabled: canEditSchedule,
    autoSaveMode: "firstDirty",
    save: saveSchedule,
    onManualSaveSuccess: () => saveFeedback.reportSuccess(),
    onManualSaveError: () => saveFeedback.reportError(),
  });

  const onScheduleSave = useCallback(() => {
    if (!isDirty()) {
      saveFeedback.reportNoChanges();
      return;
    }
    saveFeedback.startSaving();
    void manualSave();
  }, [isDirty, manualSave, saveFeedback]);

  useEffect(() => {
    const next = schedulePayloadFromProject(project, schedule);
    baselineRef.current = next;
    if (!isDirty()) setBaseline(next);
  }, [
    project.id,
    schedule,
    project.startDate,
    project.contractCompletionDate,
    setBaseline,
    isDirty,
  ]);

  const syncDraftDates = useCallback(
    (patch: Partial<ScheduleDraftPayload>) => {
      updateDraft((prev) => ({
        ...prev,
        ...patch,
        stages: prev.stages,
      }));
      if (patch.startDate !== undefined) {
        setProject({ ...project, startDate: patch.startDate });
      }
      if (patch.contractCompletionDate !== undefined) {
        setProject({
          ...project,
          contractCompletionDate: patch.contractCompletionDate,
          forecastCompletionDate:
            patch.forecastCompletionDate || patch.contractCompletionDate,
        });
      }
    },
    [project, setProject, updateDraft],
  );

  const onStagesChanged = useCallback(
    (stages: ScheduleItem[]) => {
      setSchedule(stages);
      updateDraft((prev) => ({ ...prev, stages }));
    },
    [setSchedule, updateDraft],
  );

  async function onPrintSchedulePdf() {
    if (schedulePrintBusy) return;
    setSchedulePrintBusy(true);
    try {
      const { printWorkSchedulePdf } = await import(
        "@/lib/work-print-pdf/print-work-schedule"
      );
      await printWorkSchedulePdf({
        project,
        stages: summary.ordered,
      });
    } catch (err) {
      window.alert(
        err instanceof Error ? err.message : "Could not generate PDF.",
      );
    } finally {
      setSchedulePrintBusy(false);
    }
  }

  return (
    <SiteSection
      title="Project schedule"
      description="Stage timeline from commence to target handover, plus the monthly work calendar."
      action={
        <div className="site-schedule-header-actions">
          <div className="site-schedule-header-row site-schedule-header-row--buttons">
            <button
              type="button"
              className="site-month-cal-nav-btn site-month-cal-nav-btn--accent site-schedule-print-btn"
              disabled={schedulePrintBusy || !summary.ordered.length}
              onClick={() => void onPrintSchedulePdf()}
            >
              {schedulePrintBusy ? "Generating…" : "Print PDF"}
            </button>
            {canEditSchedule ? (
              <SiteSaveButton
                state={saveUiState}
                feedback={saveFeedback}
                onSave={onScheduleSave}
              />
            ) : null}
          </div>
          <div className="site-schedule-header-row site-schedule-header-row--dates">
            <div className="site-schedule-dates-inline">
              <SiteField
                label="Project commence date"
                className="site-schedule-date-field"
              >
                <SiteInput
                  type="date"
                  value={project.startDate || ""}
                  disabled={!canEditSettings}
                  onChange={(e) => {
                    if (!canEditSettings) return;
                    syncDraftDates({
                      startDate: e.target.value,
                    });
                  }}
                />
              </SiteField>
              <SiteField
                label="Target handover date"
                className="site-schedule-date-field"
              >
                <SiteInput
                  type="date"
                  value={project.contractCompletionDate || ""}
                  disabled={!canEditSettings}
                  onChange={(e) => {
                    if (!canEditSettings) return;
                    const contractCompletionDate = e.target.value;
                    syncDraftDates({
                      contractCompletionDate,
                      forecastCompletionDate:
                        project.forecastCompletionDate ||
                        contractCompletionDate,
                    });
                  }}
                />
              </SiteField>
            </div>
          </div>
        </div>
      }
    >
      <WeekTimeline
        project={project}
        stages={summary.ordered}
        editable={canEditSchedule}
        deferWrites={canEditSchedule}
        onChanged={onStagesChanged}
      />
      <div style={{ marginTop: 28 }}>
        <MonthWorkCalendar
          project={project}
          projectId={project.id}
          workspaceId={project.workspaceId}
          stages={summary.ordered}
          projectCommenceDate={project.startDate || ""}
          projectHandoverDate={project.contractCompletionDate || ""}
          editable={canEditSchedule}
          clientVisibleOnly={isClientMember}
          showSectionHeading
          beforeGenerateFromSchedule={
            canEditSchedule ? () => flushPending() : undefined
          }
        />
      </div>
    </SiteSection>
  );
}