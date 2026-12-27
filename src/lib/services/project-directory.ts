"use client";

import { getFirebaseAuth } from "@/lib/firebase";
import { AUTH_BYPASS, DEMO_PROJECTS } from "@/lib/demo";
import { appMemoryCache } from "@/lib/cache/memory-cache";
import { getCacheGeneration } from "@/lib/cache/invalidation";
import { STALE } from "@/lib/cache/stale-times";
import type { MyProject } from "./projects";

export type ProjectListPageResult = {
  projects: MyProject[];
  nextCursor: string | null;
  hasMore: boolean;
  pageSize: number;
  mode: "discovery" | "workspace" | "search" | "full";
};

export type ProjectListQuery = {
  scope?: "page" | "full" | "search";
  mode?: "discovery" | "workspace";
  workspaceId?: string;
  cursor?: string | null;
  createdBy?: string | null;
  search?: string;
  includeShareCounts?: boolean;
  /** Isolates Client vs Admin/Colleague list caches. */
  audience?: "client" | "staff";
};

function listCacheKey(uid: string, q: ProjectListQuery) {
  return [
    "projects",
    q.audience || "staff",
    q.scope || "page",
    q.mode || "discovery",
    q.workspaceId || "",
    q.cursor || "",
    q.createdBy || "",
    q.search || "",
    q.includeShareCounts ? "1" : "0",
  ].join(":");
}

async function fetchProjectListApi(
  q: ProjectListQuery,
  token: string,
): Promise<ProjectListPageResult> {
  const params = new URLSearchParams();
  if (q.scope === "full") params.set("scope", "full");
  if (q.search) params.set("search", q.search);
  if (q.workspaceId) params.set("workspaceId", q.workspaceId);
  if (q.cursor) params.set("cursor", q.cursor);
  if (q.createdBy) params.set("createdBy", q.createdBy);
  if (q.mode === "workspace") params.set("mode", "workspace");
  if (q.includeShareCounts) params.set("includeShareCounts", "1");

  const res = await fetch(`/api/projects/list?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as ProjectListPageResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || "We could not load your projects.");
  }
  return {
    projects: data.projects || [],
    nextCursor: data.nextCursor ?? null,
    hasMore: Boolean(data.hasMore),
    pageSize: data.pageSize || 30,
    mode: (data.mode as ProjectListPageResult["mode"]) || "discovery",
  };
}

export async function fetchProjectList(
  uid: string,
  query: ProjectListQuery,
): Promise<ProjectListPageResult> {
  if (AUTH_BYPASS) {
    const all = [...DEMO_PROJECTS] as MyProject[];
    const filtered = query.search
      ? all.filter(() => true)
      : all;
    return {
      projects: filtered,
      nextCursor: null,
      hasMore: false,
      pageSize: 30,
      mode: "full",
    };
  }
  const current = getFirebaseAuth().currentUser;
  if (!current) {
    return {
      projects: [],
      nextCursor: null,
      hasMore: false,
      pageSize: 30,
      mode: "discovery",
    };
  }
  const token = await current.getIdToken();
  const key = `uid:${uid}:${listCacheKey(uid, query)}`;
  const gen = getCacheGeneration();
  const staleMs =
    query.scope === "full" ? STALE.projectList : STALE.projectList;
  try {
    const { data } = await appMemoryCache.fetch(
      key,
      () => fetchProjectListApi(query, token),
      {
        staleTimeMs: staleMs,
        revalidate: query.scope !== "search",
        generation: gen,
        force: false,
      },
    );
    return data;
  } catch (err) {
    appMemoryCache.invalidate(key);
    throw err;
  }
}

/** Full authorized directory for selectors (Media, Access, …). */
export async function fetchProjectDirectoryFull(
  uid: string,
  audience: "client" | "staff" = "staff",
): Promise<MyProject[]> {
  const page = await fetchProjectList(uid, {
    scope: "full",
    includeShareCounts: false,
    audience,
  });
  return page.projects;
}

/** Back-compat wrapper — uses full directory cache. */
export async function fetchMyProjectsCached(uid: string): Promise<MyProject[]> {
  return fetchProjectDirectoryFull(uid);
}

export function peekProjectListResult(
  uid: string,
  query: ProjectListQuery,
): { data: ProjectListPageResult; fresh: boolean } | undefined {
  const key = `uid:${uid}:${listCacheKey(uid, query)}`;
  return appMemoryCache.peek<ProjectListPageResult>(key);
}

export function peekProjectDirectoryFull(
  uid: string,
  audience: "client" | "staff" = "staff",
): MyProject[] | undefined {
  const hit = peekProjectListResult(uid, {
    scope: "full",
    includeShareCounts: false,
    audience,
  });
  return hit?.data.projects;
}