"use client";

import { STALE } from "./stale-times";
import {
  fetchScoped,
  invalidateScoped,
  invalidateScopedPrefix,
  peekScoped,
  peekScopedFresh,
  scopedCacheKey,
} from "./scoped-fetch";
import { appMemoryCache } from "./memory-cache";
import {
  fetchProjectResolve,
  listTrashedProjects,
  type ResolvedProject,
} from "@/lib/services/projects";
import { listWorkspaceInvitations } from "@/lib/services/invites";
import {
  fetchAllocatableProjects,
  fetchManagedAccounts,
  type AllocatableProject,
  type ManagedAccountSummary,
} from "@/lib/services/admin-users";
import { listPurchases } from "@/lib/services/purchases";
import type { PurchaseItem, PurchasesNavKey } from "@/lib/types";
import { listSchedule } from "@/lib/services/schedule";
import { listUpdates } from "@/lib/services/updates";
import { listLatestMedia, countMediaPages } from "@/lib/services/media-pagination";
import { buildDashboardAlerts } from "@/lib/services/reminders";
import type { Project } from "@/lib/types";
import {
  getProjectOverviewBundle,
  setProjectOverviewBundle,
  type ProjectOverviewBundle,
} from "./project-overview-cache";

export type PurchasesListKey = {
  projectId: string;
  workspaceId: string;
  category: import("@/lib/types").PurchaseCategory;
  clientOnly: boolean;
  includePrivateCost: boolean;
  rmbToSgdRate: number;
};

function resolveKey(projectId: string, workspaceIdHint?: string) {
  return `resolve:${projectId}:${workspaceIdHint || ""}`;
}

function purchasesKey(p: PurchasesListKey) {
  return [
    "purchases",
    p.projectId,
    p.workspaceId,
    p.category,
    p.clientOnly ? "client" : "staff",
    p.includePrivateCost ? "cost" : "public",
    String(p.rmbToSgdRate),
  ].join(":");
}

const purchasesCategoryMemory = new Map<string, PurchasesNavKey>();

export function getRememberedPurchasesCategory(
  uid: string,
  projectId: string,
): PurchasesNavKey | undefined {
  return purchasesCategoryMemory.get(`${uid}:${projectId}`);
}

export function setRememberedPurchasesCategory(
  uid: string,
  projectId: string,
  category: PurchasesNavKey,
) {
  purchasesCategoryMemory.set(`${uid}:${projectId}`, category);
}

export type PurchasesAllListKey = Omit<PurchasesListKey, "category">;

export async function cachedListAllPurchases(
  uid: string,
  params: PurchasesAllListKey,
) {
  const { data } = await fetchScoped(
    uid,
    [
      "purchases-all",
      params.projectId,
      params.workspaceId,
      params.clientOnly ? "client" : "staff",
      params.includePrivateCost ? "cost" : "public",
      String(params.rmbToSgdRate),
    ].join(":"),
    () =>
      listPurchases(params.projectId, {
        rmbToSgdRate: params.rmbToSgdRate,
        workspaceId: params.workspaceId,
        clientOnly: params.clientOnly,
        includePrivateCost: params.includePrivateCost,
      }),
    { staleTimeMs: STALE.purchases, revalidate: true },
  );
  return data;
}

export async function cachedProjectResolve(
  uid: string,
  projectId: string,
  workspaceIdHint?: string,
) {
  const key = resolveKey(projectId, workspaceIdHint);
  const { data } = await fetchScoped(
    uid,
    key,
    () => fetchProjectResolve(projectId, workspaceIdHint),
    { staleTimeMs: STALE.projectOverview, revalidate: true },
  );
  return data;
}

export function peekCachedProjectResolve(
  uid: string,
  projectId: string,
  workspaceIdHint?: string,
) {
  return peekScopedFresh<ResolvedProject | null>(
    uid,
    resolveKey(projectId, workspaceIdHint),
  );
}

export async function cachedWorkspaceInvitations(uid: string) {
  const { data } = await fetchScoped(
    uid,
    "access:invitations",
    () => listWorkspaceInvitations(),
    { staleTimeMs: STALE.access, revalidate: true },
  );
  return data;
}

export function peekCachedWorkspaceInvitations(uid: string) {
  return peekScoped<{
    members: Awaited<ReturnType<typeof listWorkspaceInvitations>>["members"];
    pendingInvitations: Awaited<
      ReturnType<typeof listWorkspaceInvitations>
    >["pendingInvitations"];
  }>(uid, "access:invitations");
}

export async function cachedAllocatableProjects(uid: string) {
  const { data } = await fetchScoped(
    uid,
    "management:allocatable",
    () => fetchAllocatableProjects(),
    { staleTimeMs: STALE.management, revalidate: true },
  );
  return data;
}

export function peekCachedAllocatableProjects(uid: string) {
  return peekScoped<AllocatableProject[]>(uid, "management:allocatable");
}

export async function cachedManagedAccounts(uid: string) {
  const { data } = await fetchScoped(
    uid,
    "management:accounts",
    () => fetchManagedAccounts(),
    { staleTimeMs: STALE.management, revalidate: true },
  );
  return data;
}

export function peekCachedManagedAccounts(uid: string) {
  return peekScoped<ManagedAccountSummary[]>(uid, "management:accounts");
}

export async function cachedListPurchases(
  uid: string,
  params: PurchasesListKey,
) {
  const key = purchasesKey(params);
  const { data } = await fetchScoped(
    uid,
    key,
    () =>
      listPurchases(params.projectId, {
        category: params.category,
        rmbToSgdRate: params.rmbToSgdRate,
        workspaceId: params.workspaceId,
        clientOnly: params.clientOnly,
        includePrivateCost: params.includePrivateCost,
      }),
    { staleTimeMs: STALE.purchases, revalidate: true },
  );
  return data;
}

export function peekCachedListPurchases(
  uid: string,
  params: PurchasesListKey,
): PurchaseItem[] | undefined {
  return peekScopedFresh(uid, purchasesKey(params));
}

export function invalidatePurchasesForProject(
  uid: string,
  projectId: string,
  workspaceId: string,
) {
  invalidateScopedPrefix(uid, `purchases:${projectId}:${workspaceId}:`);
  invalidateScopedPrefix(uid, `purchases-all:${projectId}:${workspaceId}:`);
}

export function patchPurchasesCategoryCache(
  uid: string,
  params: PurchasesListKey,
  mutator: (items: PurchaseItem[]) => PurchaseItem[],
) {
  const key = purchasesKey(params);
  const peeked = peekScoped<PurchaseItem[]>(uid, key);
  if (!peeked) return;
  appMemoryCache.set(
    scopedCacheKey(uid, key),
    mutator([...peeked.data]),
    STALE.purchases,
  );
}

export async function cachedDashboardAlerts(uid: string, projects: Project[]) {
  const fingerprint = projects.map((p) => p.id).join(",");
  const key = `dashboard:alerts:${fingerprint.length}:${projects.length}`;
  const { data } = await fetchScoped(
    uid,
    key,
    () => buildDashboardAlerts(projects),
    { staleTimeMs: STALE.dashboard, revalidate: true },
  );
  return data;
}

export type { ProjectOverviewBundle } from "./project-overview-cache";

export type LoadOverviewParams = {
  uid: string;
  projectId: string;
  workspaceIdHint?: string;
};

export async function loadProjectOverviewBundle(
  params: LoadOverviewParams,
  options?: { force?: boolean },
): Promise<ProjectOverviewBundle | null> {
  const { uid, projectId, workspaceIdHint } = params;
  const mem = getProjectOverviewBundle(uid, projectId);
  if (
    mem &&
    !options?.force &&
    Date.now() - mem.fetchedAt < STALE.projectOverview
  ) {
    void loadProjectOverviewBundle(params, { force: true }).catch(() => {});
    return mem;
  }

  const resolved = await cachedProjectResolve(uid, projectId, workspaceIdHint);
  if (!resolved?.project) return null;
  const ws = resolved.workspaceId;
  const clientOnly = resolved.memberType === "CLIENT";

  const [schedule, updates, overviewMedia, photos, videos] = await Promise.all([
    fetchScoped(
      uid,
      `schedule:${projectId}:${ws}:${clientOnly ? "client" : "staff"}`,
      () => listSchedule(projectId, { workspaceId: ws, clientOnly }),
      { staleTimeMs: STALE.projectSchedule, revalidate: true },
    ).then((r) => r.data),
    fetchScoped(
      uid,
      `updates:${projectId}:${ws}:${clientOnly ? "client" : "staff"}`,
      () => listUpdates(projectId, { workspaceId: ws, clientOnly }),
      { staleTimeMs: STALE.journal, revalidate: true },
    ).then((r) => r.data),
    fetchScoped(
      uid,
      `overviewMedia:${projectId}:${ws}:${clientOnly ? "client" : "staff"}`,
      () =>
        listLatestMedia(
          { projectId, workspaceId: ws, clientOnly },
          8,
        ),
      { staleTimeMs: STALE.mediaMetadata, revalidate: true },
    ).then((r) => r.data),
    fetchScoped(
      uid,
      `mediaCount:photo:${projectId}:${ws}:${clientOnly ? "client" : "staff"}`,
      () =>
        countMediaPages({
          projectId,
          workspaceId: ws,
          clientOnly,
          type: "photo",
        }),
      { staleTimeMs: STALE.mediaMetadata, revalidate: true },
    ).then((r) => r.data),
    fetchScoped(
      uid,
      `mediaCount:video:${projectId}:${ws}:${clientOnly ? "client" : "staff"}`,
      () =>
        countMediaPages({
          projectId,
          workspaceId: ws,
          clientOnly,
          type: "video",
        }),
      { staleTimeMs: STALE.mediaMetadata, revalidate: true },
    ).then((r) => r.data),
  ]);

  const bundle: Omit<ProjectOverviewBundle, "fetchedAt"> = {
    resolved,
    schedule,
    updates,
    overviewMedia,
    photoCount: photos.totalCount,
    videoCount: videos.totalCount,
  };
  setProjectOverviewBundle(uid, projectId, bundle);
  return { ...bundle, fetchedAt: Date.now() };
}

export function peekProjectOverviewBundle(uid: string, projectId: string) {
  return getProjectOverviewBundle(uid, projectId);
}

export async function cachedTrashedProjects(
  uid: string,
  workspaceId: string | undefined,
  createdByUid: string,
) {
  const key = `deleted:${workspaceId || ""}:${createdByUid}`;
  const { data } = await fetchScoped(
    uid,
    key,
    () => listTrashedProjects(workspaceId, createdByUid),
    { staleTimeMs: STALE.deleted, revalidate: true },
  );
  return data;
}

export function peekCachedTrashedProjects(
  uid: string,
  workspaceId: string | undefined,
  createdByUid: string,
) {
  return peekScoped<Project[]>(uid, `deleted:${workspaceId || ""}:${createdByUid}`);
}

export type WorkspaceMemberOption = {
  uid: string;
  displayName: string;
};

export async function cachedWorkspaceMembers(
  uid: string,
  workspaceId: string,
) {
  const key = `workspaceMembers:${workspaceId}`;
  const { data } = await fetchScoped(
    uid,
    key,
    async () => {
      const { getFirebaseAuth } = await import("@/lib/firebase");
      const token = await getFirebaseAuth().currentUser?.getIdToken();
      if (!token) return [] as WorkspaceMemberOption[];
      const res = await fetch(
        `/api/workspace/members?workspaceId=${encodeURIComponent(workspaceId)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const body = (await res.json()) as { members?: WorkspaceMemberOption[] };
      if (!res.ok) return [];
      return body.members || [];
    },
    { staleTimeMs: STALE.projectMemberFilter, revalidate: true },
  );
  return data;
}

export function peekCachedWorkspaceMembers(uid: string, workspaceId: string) {
  return peekScoped<WorkspaceMemberOption[]>(uid, `workspaceMembers:${workspaceId}`);
}

export function invalidateAccessCache(uid: string) {
  invalidateScoped(uid, "access:invitations");
}

export function invalidateManagementCache(uid: string) {
  invalidateScoped(uid, "management:allocatable");
  invalidateScoped(uid, "management:accounts");
}

export function invalidateProjectResolve(
  uid: string,
  projectId: string,
  workspaceIdHint?: string,
) {
  invalidateScoped(uid, resolveKey(projectId, workspaceIdHint));
}