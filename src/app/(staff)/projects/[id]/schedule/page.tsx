"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ManageStagesDialog } from "@/components/progress/manage-stages";
import { MonthWorkCalendar } from "@/components/progress/month-calendar";
import {
  SiteButton,
  SitePageHeader,
  SiteSection,
  SiteSpinner,
} from "@/components/progress/primitives";
import { WeekTimeline } from "@/components/progress/week-timeline";
import { useAuth } from "@/lib/auth-context";
import { usePageWidth } from "@/lib/page-width";
import {
  cachedProjectResolve,
  peekCachedProjectResolve,
  peekProjectOverviewBundle,
} from "@/lib/cache/cached-data";
import { summarizeSchedule } from "@/lib/services/schedule";
import type { ColleaguePermissions, Project, ScheduleItem } from "@/lib/types";
import { getProjectDisplayName } from "@/lib/utils";

/**
 * Kept for deep links / bookmarks. Primary schedule entry is Project Overview.
 */
export default function SchedulePage() {
  usePageWidth("wide");
  const { id } = useParams<{ id: string }>();
  const { profile } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [schedule, setSchedule] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [manageOpen, setManageOpen] = useState(false);
  const [access, setAccess] = useState<{
    isOwner: boolean;
    memberType: string | null;
    effectivePermissions: ColleaguePermissions | null;
  }>({
    isOwner: false,
    memberType: null,
    effectivePermissions: null,
  });

  useEffect(() => {
    if (!profile?.uid) return;
    const overview = peekProjectOverviewBundle(profile.uid, id);
    if (overview) {
      const resolved = overview.resolved;
      setAccess({
        isOwner: Boolean(resolved.isOwner),
        memberType: resolved.memberType ?? null,
        effectivePermissions: resolved.effectivePermissions ?? null,
      });
      setProject(resolved.project);
      setSchedule(overview.schedule);
      setLoading(false);
    } else {
      const resolved = peekCachedProjectResolve(profile.uid, id);
      if (resolved?.project) {
        setProject(resolved.project);
        setAccess({
          isOwner: resolved.isOwner,
          memberType: resolved.memberType ?? null,
          effectivePermissions: resolved.effectivePermissions ?? null,
        });
        setLoading(false);
      }
    }
    void cachedProjectResolve(profile.uid, id)
      .then(async (resolved) => {
        const p = resolved?.project ?? null;
        const memberType = resolved?.memberType ?? null;
        setAccess({
          isOwner: Boolean(resolved?.isOwner),
          memberType,
          effectivePermissions: resolved?.effectivePermissions ?? null,
        });
        setProject(p);
        const bundle = peekProjectOverviewBundle(profile.uid, id);
        if (bundle?.schedule.length) {
          setSchedule(bundle.schedule);
          return;
        }
        if (!p || !resolved?.workspaceId) {
          setSchedule([]);
          return;
        }
        const { loadProjectOverviewBundle } = await import(
          "@/lib/cache/cached-data"
        );
        const loaded = await loadProjectOverviewBundle(
          { uid: profile.uid, projectId: id },
          { force: false },
        );
        setSchedule(loaded?.schedule ?? []);
      })
      .catch((err) => {
        console.error("[schedule page]", err);
        setSchedule([]);
      })
      .finally(() => setLoading(false));
  }, [id, profile?.uid]);

  if (loading && !project) return <SiteSpinner />;
  if (!project) {
    return <p style={{ color: "var(--site-text-secondary)" }}>Project not found.</p>;
  }

  const summary = summarizeSchedule(schedule);
  const canEditSchedule =
    access.isOwner || access.effectivePermissions?.updateSchedule === true;
  const isClientMember = access.memberType === "CLIENT";

  return (
    <div>
      <SitePageHeader
        kicker={getProjectDisplayName(project)}
        title="Project schedule"
        description="Same timeline and monthly calendar as Overview. Prefer Overview for day-to-day viewing."
        action={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <SiteButton href={`/projects/${project.id}`} variant="ghost">
              Back to overview
            </SiteButton>
            {canEditSchedule ? (
              <SiteButton
                type="button"
                variant="accent"
                onClick={() => setManageOpen(true)}
              >
                Manage stages
              </SiteButton>
            ) : null}
          </div>
        }
      />

      <SiteSection title="Project timeline">
        <WeekTimeline
          project={project}
          stages={summary.ordered}
          editable={canEditSchedule}
          onChanged={setSchedule}
        />
      </SiteSection>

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
        />
      </div>

      {canEditSchedule ? (
        <ManageStagesDialog
          projectId={project.id}
          workspaceId={project.workspaceId}
          open={manageOpen}
          onClose={() => setManageOpen(false)}
          onChanged={setSchedule}
        />
      ) : null}
    </div>
  );
}
