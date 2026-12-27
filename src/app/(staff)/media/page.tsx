"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  SiteButton,
  SitePageHeader,
  SiteSelect,
  SiteSpinner,
} from "@/components/progress/primitives";
import { MediaDateList } from "@/components/media/media-date-list";
import { MediaLibraryUploadDialog } from "@/components/media/media-library-upload-dialog";
import { useAuth } from "@/lib/auth-context";
import { invalidateMediaLibraryCaches } from "@/lib/services/media-pagination";
import {
  fetchProjectDirectoryFull,
  peekProjectDirectoryFull,
} from "@/lib/services/project-directory";
import type { MyProject } from "@/lib/services/projects";
import { usePortalClient } from "@/lib/use-portal-client";
import type { MediaType, MediaVisibility } from "@/lib/types";
import { getProjectDisplayName } from "@/lib/utils";

function resolveFilter(searchParams: URLSearchParams) {
  const filter = searchParams.get("filter");
  if (filter) return filter;
  const type = searchParams.get("type");
  if (type === "photo" || type === "video") return type;
  return "all";
}

export default function MediaLibraryPage() {
  const { profile, user } = useAuth();
  const { portalClient } = usePortalClient(profile);
  const router = useRouter();
  const searchParams = useSearchParams();
  const [projects, setProjects] = useState<MyProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadOpen, setUploadOpen] = useState(false);

  const projectId = searchParams.get("projectId") || "";
  const filter = resolveFilter(searchParams);
  const userId = profile?.uid || user?.uid || "";

  const selectedProject = projects.find((p) => p.id === projectId) || null;
  const projectWorkspaceId =
    selectedProject?.workspaceId || selectedProject?.companyId || "";
  const isCreator = Boolean(
    selectedProject && profile?.uid && selectedProject.createdBy === profile.uid,
  );
  const isClientMember = selectedProject?.memberType === "CLIENT";
  const canUploadMedia =
    Boolean(projectId && projectWorkspaceId) &&
    !isClientMember &&
    (Boolean(selectedProject?.isOwner) ||
      selectedProject?.effectivePermissions?.uploadMedia === true);
  const canManageMediaVisibility =
    Boolean(selectedProject?.isOwner) ||
    (!isClientMember &&
      Boolean(selectedProject?.allowStaffPublish) &&
      selectedProject?.effectivePermissions?.publishMediaToClient === true);

  const typeFilter: MediaType | undefined =
    filter === "photo" || filter === "video" ? filter : undefined;
  const visibilityFilter: MediaVisibility | undefined =
    filter === "client_visible" ||
    filter === "internal" ||
    filter === "handover"
      ? filter
      : undefined;

  const filters = useMemo(() => {
    if (!projectId || !projectWorkspaceId) return null;
    return {
      projectId,
      workspaceId: projectWorkspaceId,
      clientOnly: isClientMember,
      type: typeFilter,
      visibility: isClientMember ? undefined : visibilityFilter,
    };
  }, [
    projectId,
    projectWorkspaceId,
    isClientMember,
    typeFilter,
    visibilityFilter,
  ]);

  function replaceParams(patch: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "") params.delete(key);
      else params.set(key, value);
    }
    params.delete("type");
    params.delete("page");
    const qs = params.toString();
    router.replace(qs ? `/media?${qs}` : "/media", { scroll: false });
  }

  function clearFilters() {
    replaceParams({ filter: null });
  }

  function onMediaChanged() {
    if (projectId) invalidateMediaLibraryCaches(projectId);
  }

  useEffect(() => {
    if (!profile?.uid) {
      setLoading(false);
      return;
    }
    const aud = portalClient ? "client" : "staff";
    const cached = peekProjectDirectoryFull(profile.uid, aud);
    if (cached?.length) {
      setProjects(cached);
      setLoading(false);
    }
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchProjectDirectoryFull(profile.uid, aud);
        if (cancelled) return;
        setProjects(data);
        if (!projectId && data[0]) {
          replaceParams({ projectId: data[0].id });
        }
      } catch {
        if (!cancelled) setProjects([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, portalClient]);

  if (loading && !projects.length) return <SiteSpinner />;

  return (
    <div>
      <SitePageHeader
        kicker="Archive"
        title="Media library"
        description="Browse site photos and videos by upload date (Singapore time)."
      />

      <div className="site-media-library-toolbar">
        <SiteSelect
          className="site-media-library-toolbar-project"
          value={projectId}
          onChange={(e) =>
            replaceParams({
              projectId: e.target.value || null,
            })
          }
          aria-label="Project"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {getProjectDisplayName(p)}
            </option>
          ))}
        </SiteSelect>

        <SiteSelect
          value={filter}
          onChange={(e) =>
            replaceParams({
              filter: e.target.value === "all" ? null : e.target.value,
            })
          }
          aria-label="Media type"
        >
          <option value="all">All</option>
          <option value="photo">Photos</option>
          <option value="video">Videos</option>
          {!isClientMember ? (
            <>
              <option value="client_visible">Client visible</option>
              <option value="internal">Internal</option>
              <option value="handover">Handover</option>
            </>
          ) : null}
        </SiteSelect>

        <SiteButton type="button" variant="ghost" onClick={clearFilters}>
          Clear filters
        </SiteButton>

        {canUploadMedia ? (
          <SiteButton
            type="button"
            variant="accent"
            onClick={() => setUploadOpen(true)}
          >
            Upload
          </SiteButton>
        ) : null}
      </div>

      {filters && userId && projectWorkspaceId ? (
        <MediaDateList
          filters={filters}
          userId={userId}
          workspaceId={projectWorkspaceId}
          canDelete={isCreator}
          canManageVisibility={canManageMediaVisibility}
          onMediaChanged={onMediaChanged}
        />
      ) : null}

      {!projects.length ? (
        <p style={{ color: "var(--site-text-secondary)" }}>
          No projects yet. Create a project first.
        </p>
      ) : null}

      {canUploadMedia && projectId && projectWorkspaceId ? (
        <MediaLibraryUploadDialog
          open={uploadOpen}
          projectId={projectId}
          workspaceId={projectWorkspaceId}
          onClose={() => setUploadOpen(false)}
          onUploaded={() => onMediaChanged()}
        />
      ) : null}
    </div>
  );
}