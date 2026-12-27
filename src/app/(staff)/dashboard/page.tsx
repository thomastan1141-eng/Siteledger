"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, CalendarClock, Camera, FolderKanban } from "lucide-react";
import {
  SitePageHeader,
  SiteSection,
  SiteSpinner,
} from "@/components/progress/primitives";
import { ForecastPill, ProjectStatusPill } from "@/components/progress/status";
import { Button, Card, DataTable } from "@/components/ui";
import { getOverviewDisplayImage } from "@/lib/project-3d";
import { useAuth } from "@/lib/auth-context";
import { fetchMyProjects } from "@/lib/services/projects";
import { cachedDashboardAlerts } from "@/lib/cache/cached-data";
import { peekProjectDirectoryFull } from "@/lib/services/project-directory";
import { buildDashboardAlerts } from "@/lib/services/reminders";
import type { Project } from "@/lib/types";
import {
  formatDate,
  formatDateTime,
  getProjectDisplayTitle,
} from "@/lib/utils";

function todayLabel() {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());
}

export default function DashboardPage() {
  const { profile } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [alerts, setAlerts] = useState<
    Awaited<ReturnType<typeof buildDashboardAlerts>>
  >([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profile?.uid) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      const cached = peekProjectDirectoryFull(profile.uid, "staff");
      if (cached?.length) {
        setProjects(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      try {
        const all = await fetchMyProjects();
        if (cancelled) return;
        setProjects(all);
        setAlerts(await cachedDashboardAlerts(profile.uid, all));
      } catch {
        if (!cancelled) {
          setProjects([]);
          setAlerts([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profile?.uid]);

  const active = useMemo(
    () => projects.filter((p) => p.status === "in_progress"),
    [projects],
  );

  const featured = useMemo(() => {
    if (!active.length) return null;
    return [...active].sort((a, b) =>
      (b.lastUpdateAt || "").localeCompare(a.lastUpdateAt || ""),
    )[0];
  }, [active]);

  const recent = useMemo(
    () =>
      [...projects]
        .filter((p) => p.lastUpdateAt)
        .sort((a, b) => (b.lastUpdateAt || "").localeCompare(a.lastUpdateAt || ""))
        .slice(0, 5),
    [projects],
  );

  if (loading && !projects.length) {
    return (
      <div>
        <SitePageHeader
          kicker="Today"
          title={todayLabel()}
          description="Loading your dashboard…"
        />
        <SiteSection title="Projects" description="">
          <div className="sl-projects-skeleton" aria-hidden>
            <div className="sl-projects-skeleton-row" />
            <div className="sl-projects-skeleton-row" />
          </div>
        </SiteSection>
      </div>
    );
  }

  const missingToday = alerts.filter((a) => a.type === "missing_today").length;
  const scheduleWatch = alerts.filter(
    (a) => a.type === "delayed" || a.type === "completion_soon",
  ).length;
  const heroImage = featured
    ? getOverviewDisplayImage(featured, "staff") || featured.coverPhotoUrl
    : null;

  return (
    <div>
      <SitePageHeader
        title="Today on site"
        meta={
          <p
            className="sl-page-desc"
            style={{ marginTop: 4, fontSize: 13 }}
          >
            {todayLabel()}
          </p>
        }
        description="Active projects, field updates, and items that need attention."
        action={
          <Button href="/projects/new" variant="accent">
            New project
          </Button>
        }
      />

      <div className="sl-dash-hero-row">
        {featured ? (
          <Link
            href={`/projects/${featured.id}`}
            className="sl-dash-featured"
          >
            {heroImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={heroImage} alt="" />
            ) : null}
            <div className="sl-dash-featured-overlay">
              <p style={{ margin: "0 0 6px", fontSize: 11, opacity: 0.8 }}>
                {active.length} active {active.length === 1 ? "project" : "projects"}
              </p>
              <h2>{getProjectDisplayTitle(featured)}</h2>
              <p>
                {featured.clientName}
                {featured.lastUpdateAt
                  ? ` · Last update ${formatDateTime(featured.lastUpdateAt)}`
                  : ""}
              </p>
            </div>
          </Link>
        ) : (
          <Card className="sl-dash-featured" style={{ minHeight: 280, display: "grid", placeItems: "center" }}>
            <p style={{ margin: 0, color: "var(--sl-text-secondary)", fontSize: 14 }}>
              No active projects yet. Create one to get started.
            </p>
          </Card>
        )}

        <Card className="sl-dash-summary">
          <div className="sl-dash-summary-stat">
            <span className="sl-dash-summary-icon" aria-hidden>
              <AlertCircle size={18} strokeWidth={2} />
            </span>
            <div>
              <span>Needs update</span>
              <strong>{missingToday}</strong>
            </div>
          </div>
          <div className="sl-dash-summary-stat">
            <span className="sl-dash-summary-icon" aria-hidden>
              <CalendarClock size={18} strokeWidth={2} />
            </span>
            <div>
              <span>Schedule watch</span>
              <strong>{scheduleWatch}</strong>
            </div>
          </div>
          <div className="sl-dash-summary-stat">
            <span className="sl-dash-summary-icon" aria-hidden>
              <Camera size={18} strokeWidth={2} />
            </span>
            <div>
              <span>Latest upload</span>
              <strong style={{ fontSize: 15 }}>
                {recent[0]
                  ? formatDateTime(recent[0].lastUpdateAt)
                  : "No uploads yet"}
              </strong>
            </div>
          </div>
          <div className="sl-dash-summary-stat">
            <span className="sl-dash-summary-icon" aria-hidden>
              <FolderKanban size={18} strokeWidth={2} />
            </span>
            <div>
              <span>All projects</span>
              <strong>{projects.length}</strong>
            </div>
          </div>
        </Card>
      </div>

      <SiteSection
        title="Attention"
        description="Missing daily journals and schedule reminders."
      >
        {!alerts.length ? (
          <p style={{ color: "var(--sl-text-secondary)", fontSize: 13, margin: 0 }}>
            All clear for today.
          </p>
        ) : (
          <div className="sl-dash-attn-list">
            {alerts.map((alert, i) => (
              <Link
                key={`${alert.projectId}-${alert.type}-${i}`}
                href={`/projects/${alert.projectId}`}
                className="sl-dash-attn-item"
              >
                <span className="sl-dash-attn-dot" />
                <div>
                  <h4>{alert.projectName}</h4>
                  <p>{alert.message}</p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </SiteSection>

      <SiteSection
        title="Projects"
        description="In-progress sites on your workspace."
        action={
          <Button href="/projects" variant="ghost">
            View all
          </Button>
        }
      >
        {!active.length ? (
          <p style={{ color: "var(--sl-text-secondary)", fontSize: 13, margin: 0 }}>
            No active projects yet.
          </p>
        ) : (
          <DataTable>
            <thead>
              <tr>
                <th style={{ width: 52 }} />
                <th>Project</th>
                <th>Client</th>
                <th>Forecast</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {active.map((project) => (
                <tr key={project.id}>
                  <td>
                    <Link href={`/projects/${project.id}`} className="sl-project-thumb-cell">
                      {project.coverPhotoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={project.coverPhotoUrl} alt="" />
                      ) : null}
                    </Link>
                  </td>
                  <td>
                    <Link
                      href={`/projects/${project.id}`}
                      style={{
                        fontWeight: 650,
                        color: "inherit",
                        textDecoration: "none",
                      }}
                    >
                      {getProjectDisplayTitle(project)}
                    </Link>
                  </td>
                  <td style={{ color: "var(--sl-text-secondary)" }}>
                    {project.clientName || "—"}
                  </td>
                  <td style={{ color: "var(--sl-text-secondary)" }}>
                    {formatDate(project.forecastCompletionDate)}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <ProjectStatusPill status={project.status} />
                      <ForecastPill status={project.forecastStatus} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </SiteSection>
    </div>
  );
}