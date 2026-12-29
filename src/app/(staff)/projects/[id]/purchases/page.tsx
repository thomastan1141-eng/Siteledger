"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  ProjectChrome,
  ProjectChromeActions,
} from "@/components/progress/project-chrome";
import { PurchasesPanel } from "@/components/progress/purchases-panel";
import { SiteSpinner } from "@/components/progress/primitives";
import { useAuth } from "@/lib/auth-context";
import { usePageWidth } from "@/lib/page-width";
import {
  cachedProjectResolve,
  peekCachedProjectResolve,
} from "@/lib/cache/cached-data";
import type { ColleaguePermissions, Project } from "@/lib/types";

export default function ProjectPurchasesPage() {
  usePageWidth("data");
  const { id } = useParams<{ id: string }>();
  const { profile } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [access, setAccess] = useState<{
    isOwner: boolean;
    memberType: string | null;
    effectivePermissions: ColleaguePermissions | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profile?.uid) return;
    const cached = peekCachedProjectResolve(profile.uid, id);
    if (cached?.project) {
      setProject(cached.project);
      setAccess({
        isOwner: cached.isOwner,
        memberType: cached.memberType ?? null,
        effectivePermissions: cached.effectivePermissions,
      });
      setLoading(false);
    }
    void cachedProjectResolve(profile.uid, id)
      .then((resolved) => {
        setProject(resolved?.project ?? null);
        setAccess(
          resolved
            ? {
                isOwner: resolved.isOwner,
                memberType: resolved.memberType ?? null,
                effectivePermissions: resolved.effectivePermissions,
              }
            : null,
        );
      })
      .finally(() => setLoading(false));
  }, [id, profile?.uid]);

  if (loading && !project) return <SiteSpinner />;
  if (!project) {
    return (
      <p style={{ color: "var(--site-text-secondary)" }}>Project not found.</p>
    );
  }

  const isClientMember = access?.memberType === "CLIENT";
  const canAddJournal =
    access?.isOwner || access?.effectivePermissions?.addJournal === true;

  return (
    <div className="sl-project-detail">
      <ProjectChrome
        project={project}
        activeTab="purchases"
        hiddenTabs={isClientMember ? ["settings"] : undefined}
        tabLabels={isClientMember ? { journal: "Journey" } : undefined}
        actions={
          <ProjectChromeActions
            projectId={project.id}
            showJournal={Boolean(canAddJournal)}
          />
        }
      />
      <PurchasesPanel
        project={project}
        onProjectUpdated={setProject}
        // Clients see public purchase rows only — never private Cost.
        clientMode={isClientMember}
        access={
          access
            ? {
                isOwner: access.isOwner,
                effectivePermissions: access.effectivePermissions,
              }
            : null
        }
      />
    </div>
  );
}
