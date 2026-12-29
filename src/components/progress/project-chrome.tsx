"use client";

import Link from "next/link";
import {
  Images,
  LayoutDashboard,
  NotebookPen,
  Settings,
  ShoppingCart,
  type LucideIcon,
} from "lucide-react";
import {
  SiteButton,
  SitePageHeader,
  SitePill,
} from "@/components/progress/primitives";
import {
  ForecastPill,
  ProjectStatusPill,
} from "@/components/progress/status";
import type { Project } from "@/lib/types";
import {
  formatDate,
  getProjectDisplayTitle,
  getProjectManagerName,
  isProjectIncomplete,
} from "@/lib/utils";

export type ProjectTabKey =
  | "overview"
  | "journal"
  | "media"
  | "purchases"
  | "settings";

const TABS: Array<{
  key: ProjectTabKey;
  label: string;
  icon: LucideIcon;
}> = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "journal", label: "Journal", icon: NotebookPen },
  { key: "media", label: "Media", icon: Images },
  { key: "purchases", label: "Purchases", icon: ShoppingCart },
  { key: "settings", label: "Settings", icon: Settings },
];

function ProjectModuleTabContent({
  icon: Icon,
  label,
}: {
  icon: LucideIcon;
  label: string;
}) {
  return (
    <>
      <Icon className="site-project-module-tab-icon" aria-hidden />
      <span className="site-project-module-tab-label">{label}</span>
    </>
  );
}

export function projectTabHref(projectId: string, tab: ProjectTabKey) {
  if (tab === "purchases") return `/projects/${projectId}/purchases`;
  if (tab === "overview") return `/projects/${projectId}`;
  return `/projects/${projectId}?tab=${tab}`;
}

export function ProjectChrome({
  project,
  activeTab,
  onTabChange,
  actions,
  hiddenTabs,
  tabLabels,
}: {
  project: Project;
  activeTab: ProjectTabKey;
  /** When provided, local tabs use callbacks (main project page). Otherwise links. */
  onTabChange?: (tab: ProjectTabKey) => void;
  actions?: React.ReactNode;
  /** Tabs to omit entirely — e.g. "settings" for a Client-type member. */
  hiddenTabs?: ProjectTabKey[];
  /** Optional label overrides (e.g. Journal → Journey for CLIENT). */
  tabLabels?: Partial<Record<ProjectTabKey, string>>;
}) {
  const visibleTabs = hiddenTabs?.length
    ? TABS.filter((t) => !hiddenTabs.includes(t.key))
    : TABS;
  return (
    <>
      <SitePageHeader
        kicker={project.clientName || "Project"}
        title={getProjectDisplayTitle(project)}
        description={
          getProjectManagerName(project)
            ? `Manager · ${getProjectManagerName(project)}`
            : undefined
        }
        action={actions}
      />

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 22 }}>
        {isProjectIncomplete(project) ? <SitePill>Draft</SitePill> : null}
        <ProjectStatusPill status={project.status} />
        <ForecastPill status={project.forecastStatus} />
        <SitePill>Forecast {formatDate(project.forecastCompletionDate)}</SitePill>
        <SitePill>Contract {formatDate(project.contractCompletionDate)}</SitePill>
      </div>

      <div className="site-filter-rail site-project-module-nav">
        <div
          className="site-project-nav-inner"
          role="tablist"
          aria-label="Project modules"
        >
        {visibleTabs.map((tab) => {
          const active = activeTab === tab.key;
          const label = tabLabels?.[tab.key] || tab.label;
          if (onTabChange) {
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                className="site-project-module-tab"
                data-active={active}
                aria-selected={active}
                onClick={() => onTabChange(tab.key)}
              >
                <ProjectModuleTabContent icon={tab.icon} label={label} />
              </button>
            );
          }
          return (
            <Link
              key={tab.key}
              href={projectTabHref(project.id, tab.key)}
              role="tab"
              className="site-project-module-tab"
              data-active={active}
              aria-current={active ? "page" : undefined}
            >
              <ProjectModuleTabContent icon={tab.icon} label={label} />
            </Link>
          );
        })}
        </div>
      </div>
    </>
  );
}

export function ProjectChromeActions({
  projectId,
  onStages,
  onDelete,
  showJournal = true,
}: {
  projectId: string;
  onStages?: () => void;
  /** When provided, shows a "Delete project" action regardless of active tab. */
  onDelete?: () => void;
  /** Hide Today's journal for Client / VIEWER (read-only members). */
  showJournal?: boolean;
}) {
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {showJournal ? (
        <SiteButton href={`/projects/${projectId}/update`} variant="accent">
          Today’s journal
        </SiteButton>
      ) : null}
      {onStages ? (
        <SiteButton type="button" variant="ghost" onClick={onStages}>
          Stages
        </SiteButton>
      ) : null}
      {onDelete ? (
        <SiteButton
          type="button"
          variant="ghost"
          onClick={onDelete}
          style={{ color: "var(--site-danger)" }}
        >
          Delete project
        </SiteButton>
      ) : null}
    </div>
  );
}
