"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  SiteButton,
  SiteInput,
  SitePageHeader,
  SitePill,
} from "@/components/progress/primitives";
import { ForecastPill, ProjectStatusPill } from "@/components/progress/status";
import { useAuth } from "@/lib/auth-context";
import { useWorkspace } from "@/lib/workspace-context";
import { managedAccountMayCreateProjects } from "@/lib/account-management";
import { usePortalClient } from "@/lib/use-portal-client";
import {
  fetchProjectList,
  peekProjectListResult,
  type ProjectListPageResult,
} from "@/lib/services/project-directory";
import {
  getProjectsListSession,
  setProjectsListSession,
} from "@/lib/cache/projects-list-session";
import {
  cachedWorkspaceMembers,
  peekCachedWorkspaceMembers,
} from "@/lib/cache/cached-data";
import type { MyProject } from "@/lib/services/projects";
import { countSharedUsers } from "@/lib/services/invites";
import {
  formatDate,
  getProjectDisplayTitle,
  getProjectManagerName,
  isProjectIncomplete,
} from "@/lib/utils";

type WorkspaceMemberOption = {
  uid: string;
  displayName: string;
};

function ProjectsListSkeleton() {
  return (
    <div className="sl-projects-skeleton" aria-hidden>
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="sl-projects-skeleton-row" />
      ))}
    </div>
  );
}

export default function ProjectsPage() {
  const { profile } = useAuth();
  const { workspaceId, membership } = useWorkspace();
  const { portalClient } = usePortalClient(profile);
  const audience = portalClient ? "client" : "staff";
  const savedSession = profile?.uid
    ? getProjectsListSession(profile.uid, audience)
    : undefined;
  const [projects, setProjects] = useState<MyProject[]>([]);
  const [query, setQuery] = useState(savedSession?.query ?? "");
  const [searchApplied, setSearchApplied] = useState(
    savedSession?.searchApplied ?? "",
  );
  const [loading, setLoading] = useState(true);
  const [cursor, setCursor] = useState<string | null>(null);
  const [cursorStack, setCursorStack] = useState<(string | null)[]>(
    savedSession?.cursorStack ?? [null],
  );
  const [pageIndex, setPageIndex] = useState(savedSession?.pageIndex ?? 0);
  const [hasMore, setHasMore] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [memberFilter, setMemberFilter] = useState<string>(
    savedSession?.memberFilter ?? "all",
  );
  const [workspaceMembers, setWorkspaceMembers] = useState<
    WorkspaceMemberOption[]
  >([]);

  const isWorkspaceAdmin = useMemo(() => {
    if (portalClient) return false;
    const role = membership?.role;
    return role === "OWNER" || role === "ADMIN";
  }, [membership?.role, portalClient]);

  useEffect(() => {
    if (!profile?.uid || !workspaceId || !isWorkspaceAdmin || portalClient) {
      setWorkspaceMembers([]);
      return;
    }
    let cancelled = false;
    const peek = peekCachedWorkspaceMembers(profile.uid, workspaceId);
    if (peek?.data?.length && !cancelled) {
      setWorkspaceMembers(peek.data);
    }
    void (async () => {
      try {
        const members = await cachedWorkspaceMembers(profile.uid, workspaceId);
        if (!cancelled) setWorkspaceMembers(members);
      } catch {
        if (!cancelled) setWorkspaceMembers([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profile?.uid, workspaceId, isWorkspaceAdmin, portalClient]);

  const buildQuery = useCallback(
    (
      nextCursor: string | null,
      search: string,
    ): Parameters<typeof fetchProjectList>[1] => {
      if (search.trim()) {
        return {
          scope: "page",
          search: search.trim(),
          audience,
        };
      }
      if (isWorkspaceAdmin && workspaceId) {
        return {
          mode: "workspace",
          workspaceId,
          cursor: nextCursor,
          createdBy:
            memberFilter === "all"
              ? "all"
              : memberFilter === "me"
                ? "me"
                : memberFilter,
          includeShareCounts: true,
          audience: "staff",
        };
      }
      return {
        scope: "page",
        cursor: nextCursor,
        includeShareCounts: false,
        audience,
      };
    },
    [audience, isWorkspaceAdmin, workspaceId, memberFilter],
  );

  const loadPage = useCallback(
    async (nextCursor: string | null, search: string) => {
      if (!profile?.uid) return;
      const listQuery = buildQuery(nextCursor, search);
      const cached = peekProjectListResult(profile.uid, listQuery);
      const hadCache = Boolean(cached?.data?.projects?.length);
      if (cached?.data) {
        setProjects(cached.data.projects);
        setHasMore(cached.data.hasMore);
        setCursor(cached.data.nextCursor);
        if (cached.fresh) {
          setLoading(false);
        }
      }
      if (!hadCache || !cached?.fresh) {
        setLoading(!hadCache);
      }
      setLoadError("");
      try {
        const result = await fetchProjectList(profile.uid, listQuery);
        setProjects(result.projects);
        setHasMore(result.hasMore);
        setCursor(result.nextCursor);
      } catch (err) {
        setProjects([]);
        setHasMore(false);
        setLoadError(
          err instanceof Error
            ? err.message
            : "We could not load your projects.",
        );
      } finally {
        setLoading(false);
      }
    },
    [profile?.uid, buildQuery],
  );

  useEffect(() => {
    if (!profile?.uid) return;
    return () => {
      setProjectsListSession(profile.uid, audience, {
        query,
        searchApplied,
        pageIndex,
        cursorStack,
        memberFilter,
        scrollY: typeof window !== "undefined" ? window.scrollY : 0,
      });
    };
  }, [
    profile?.uid,
    audience,
    query,
    searchApplied,
    pageIndex,
    cursorStack,
    memberFilter,
  ]);

  useEffect(() => {
    if (!profile?.uid || !savedSession?.scrollY) return;
    requestAnimationFrame(() => {
      window.scrollTo(0, savedSession.scrollY);
    });
    // restore scroll once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  useEffect(() => {
    if (!profile?.uid) {
      setLoading(false);
      return;
    }
    void loadPage(cursorStack[pageIndex] ?? null, searchApplied);
  }, [profile?.uid, pageIndex, cursorStack, searchApplied, loadPage]);

  const onSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchApplied(query.trim());
    setPageIndex(0);
    setCursorStack([null]);
  };

  const memberOptions = useMemo(() => {
    const opts: { id: string; label: string }[] = [
      { id: "all", label: "All Members" },
      { id: "me", label: "My Projects" },
    ];
    for (const m of workspaceMembers) {
      if (m.uid === profile?.uid) continue;
      opts.push({ id: m.uid, label: m.displayName });
    }
    return opts;
  }, [workspaceMembers, profile?.uid]);

  return (
    <div>
      <SitePageHeader
        kicker="Sites"
        title="Projects"
        description="Every renovation site as a living progress journal."
        action={
          profile?.uid &&
          !portalClient &&
          managedAccountMayCreateProjects(profile) ? (
            <SiteButton href="/projects/new" variant="accent">
              New project
            </SiteButton>
          ) : null
        }
      />

      <div className="sl-projects-toolbar">
        <form onSubmit={onSearchSubmit} className="sl-projects-search">
          <SiteInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search address, client, or manager"
            aria-label="Search projects"
          />
        </form>
        {isWorkspaceAdmin && !portalClient ? (
          <select
            className="sl-projects-member-filter"
            value={memberFilter}
            onChange={(e) => {
              setMemberFilter(e.target.value);
              setPageIndex(0);
              setCursorStack([null]);
            }}
            aria-label="Filter by member"
          >
            {memberOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {loading && !projects.length ? <ProjectsListSkeleton /> : null}

      {loadError ? (
        <div className="sl-projects-load-error" role="alert">
          <p>{loadError}</p>
          <SiteButton
            type="button"
            variant="accent"
            onClick={() => void loadPage(cursorStack[pageIndex] ?? null, searchApplied)}
          >
            Retry
          </SiteButton>
        </div>
      ) : null}

      {!loadError && (!loading || projects.length) ? (
        <>
          {projects.map((project) => {
            const sharedCount = project.isOwner
              ? (project.sharedActiveCount ?? countSharedUsers(project))
              : 0;
            return (
              <div key={`${project.workspaceId || project.companyId}:${project.id}`} className="site-project-strip">
                <Link
                  href={`/projects/${project.id}`}
                  className="site-project-thumb"
                  style={{ display: "block" }}
                >
                  {project.coverPhotoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={project.coverPhotoUrl} alt="" />
                  ) : null}
                </Link>
                <Link
                  href={`/projects/${project.id}`}
                  className="site-project-meta"
                  style={{ textDecoration: "none", color: "inherit" }}
                >
                  <h3>{getProjectDisplayTitle(project)}</h3>
                  <p>
                    {project.clientName || "No client yet"}
                    {getProjectManagerName(project)
                      ? ` · ${getProjectManagerName(project)}`
                      : ""}
                  </p>
                </Link>
                <div className="site-project-side">
                  <div
                    style={{
                      display: "flex",
                      gap: 6,
                      flexWrap: "wrap",
                      justifyContent: "flex-end",
                    }}
                  >
                    {isProjectIncomplete(project) ? (
                      <SitePill>Draft</SitePill>
                    ) : null}
                    {sharedCount > 0 ? (
                      <Link
                        href={`/access?projectId=${encodeURIComponent(project.id)}`}
                        onClick={(e) => e.stopPropagation()}
                        style={{ textDecoration: "none" }}
                      >
                        <SitePill>Shared · {sharedCount}</SitePill>
                      </Link>
                    ) : null}
                    <ProjectStatusPill status={project.status} />
                    <ForecastPill status={project.forecastStatus} />
                  </div>
                  <span style={{ fontSize: 12, color: "var(--site-text-light)" }}>
                    Due {formatDate(project.forecastCompletionDate)}
                  </span>
                </div>
              </div>
            );
          })}

          {!projects.length && !loading ? (
            <p style={{ color: "var(--site-text-secondary)" }}>
              {searchApplied
                ? "No projects match this search."
                : portalClient
                  ? "No projects have been assigned to you yet."
                  : "No projects yet. Create the first site journal."}
            </p>
          ) : null}

          {!searchApplied ? (
            <div className="sl-projects-pagination">
              <SiteButton
                type="button"
                variant="ghost"
                disabled={pageIndex === 0 || loading}
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
              >
                Previous
              </SiteButton>
              <span className="sl-projects-page-indicator">
                Page {pageIndex + 1}
              </span>
              <SiteButton
                type="button"
                variant="ghost"
                disabled={!hasMore || loading}
                onClick={() => {
                  if (!cursor) return;
                  setCursorStack((stack) => {
                    const next = stack.slice(0, pageIndex + 1);
                    next.push(cursor);
                    return next;
                  });
                  setPageIndex((p) => p + 1);
                }}
              >
                Next
              </SiteButton>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}