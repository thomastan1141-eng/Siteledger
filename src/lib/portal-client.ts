import type { AppUser } from "@/lib/types";

/** Global role client on users/{uid} — not access-only colleagues. */
export function isPortalClientProfile(
  profile: Pick<AppUser, "role"> | null,
): boolean {
  return profile?.role === "client";
}

/** Project-access / portal accounts without workspace membership bootstrap. */
export function isProjectAccessOnlyAccount(
  profile: Pick<AppUser, "role" | "accountSource"> | null,
): boolean {
  if (!profile) return false;
  if (profile.role === "client") return true;
  return profile.accountSource === "access_provisioned";
}

export type PortalClientProjectHint = {
  isOwner?: boolean;
  memberType?: string | null;
};

function isPortalClientFromProjectHints(
  projects: PortalClientProjectHint[],
): boolean {
  if (!projects.length) return false;
  if (projects.some((p) => p.isOwner)) return false;
  const hasStaffSideMembership = projects.some((p) => {
    const type = String(p.memberType || "");
    return type.length > 0 && type !== "CLIENT";
  });
  if (hasStaffSideMembership) return false;
  return projects.some((p) => p.memberType === "CLIENT");
}

/**
 * Portal client identity from users/{uid} and optionally project membership
 * hints (memberType from /api/projects/list — project-scoped, not global role).
 */
export function isPortalClientUser(
  profile: Pick<AppUser, "role" | "accountSource"> | null | undefined,
  projectHints?: PortalClientProjectHint[] | null,
): boolean {
  if (!profile) return false;
  if (profile.role === "client") return true;
  if (projectHints !== undefined && projectHints !== null) {
    return isPortalClientFromProjectHints(projectHints);
  }
  return false;
}

const STAFF_ONLY_PREFIXES = [
  "/dashboard",
  "/access",
  "/projects/trash",
  "/storage",
  "/management",
  "/account",
  "/accounts",
  "/clients",
  "/people",
  "/projects/new",
];

export function isStaffOnlyPath(pathname: string): boolean {
  return STAFF_ONLY_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Client account settings live under /account; block module but allow password flows. */
export function isPortalClientBlockedPath(pathname: string): boolean {
  if (!isStaffOnlyPath(pathname)) return false;
  return true;
}