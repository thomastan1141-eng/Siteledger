"use client";

import { useEffect, useState } from "react";
import type { AppUser } from "@/lib/types";
import { isPortalClientUser, type PortalClientProjectHint } from "@/lib/portal-client";
import { fetchProjectDirectoryFull } from "@/lib/services/project-directory";

/**
 * Portal clients: global role client, admin-managed client accounts, or
 * project members with only CLIENT memberships (Access-provisioned clients).
 */
export function usePortalClient(profile: AppUser | null | undefined) {
  const [projectHints, setProjectHints] = useState<
    PortalClientProjectHint[] | null
  >(null);

  useEffect(() => {
    if (!profile?.uid) {
      setProjectHints(null);
      return;
    }
    if (isPortalClientUser(profile)) {
      setProjectHints(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const projects = await fetchProjectDirectoryFull(profile.uid, "client");
        if (cancelled) return;
        setProjectHints(
          projects.map((p) => ({
            isOwner: p.isOwner,
            memberType: p.memberType,
          })),
        );
      } catch {
        if (!cancelled) setProjectHints([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profile?.uid, profile?.role, profile?.accountSource]);

  const profileOnly = isPortalClientUser(profile);
  const resolving = Boolean(profile?.uid) && !profileOnly && projectHints === null;
  const portalClient =
    profileOnly || isPortalClientUser(profile, projectHints ?? undefined);

  return { portalClient, resolving };
}

export async function resolvePortalClientForProfile(
  profile: Pick<AppUser, "uid" | "role" | "accountSource"> | null,
): Promise<boolean> {
  if (!profile) return false;
  if (isPortalClientUser(profile)) return true;
  const projects = await fetchProjectDirectoryFull(profile.uid, "client");
  return isPortalClientUser(
    profile,
    projects.map((p) => ({ isOwner: p.isOwner, memberType: p.memberType })),
  );
}