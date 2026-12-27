import type { ResolvedProject } from "@/lib/services/projects";
import type { DailyUpdate, MediaItem, ScheduleItem } from "@/lib/types";

export type ProjectOverviewBundle = {
  resolved: ResolvedProject;
  schedule: ScheduleItem[];
  updates: DailyUpdate[];
  overviewMedia: MediaItem[];
  photoCount: number;
  videoCount: number;
  fetchedAt: number;
};

const MAX_PROJECTS = 10;
const store = new Map<string, ProjectOverviewBundle>();
const order: string[] = [];

function storeKey(uid: string, projectId: string) {
  return `${uid}:${projectId}`;
}

export function getProjectOverviewBundle(
  uid: string,
  projectId: string,
): ProjectOverviewBundle | undefined {
  return store.get(storeKey(uid, projectId));
}

export function setProjectOverviewBundle(
  uid: string,
  projectId: string,
  bundle: Omit<ProjectOverviewBundle, "fetchedAt">,
) {
  const key = storeKey(uid, projectId);
  if (!store.has(key)) {
    order.push(key);
    while (order.length > MAX_PROJECTS) {
      const oldest = order.shift();
      if (oldest) store.delete(oldest);
    }
  } else {
    const idx = order.indexOf(key);
    if (idx >= 0) {
      order.splice(idx, 1);
      order.push(key);
    }
  }
  store.set(key, { ...bundle, fetchedAt: Date.now() });
}

export function patchProjectOverviewBundle(
  uid: string,
  projectId: string,
  patch: Partial<Omit<ProjectOverviewBundle, "fetchedAt" | "resolved">> & {
    resolved?: ResolvedProject;
  },
) {
  const key = storeKey(uid, projectId);
  const existing = store.get(key);
  if (!existing) return;
  store.set(key, {
    ...existing,
    ...patch,
    resolved: patch.resolved ?? existing.resolved,
    fetchedAt: Date.now(),
  });
}

export function clearProjectOverviewForUser(uid: string) {
  for (const key of [...store.keys()]) {
    if (key.startsWith(`${uid}:`)) store.delete(key);
  }
  for (let i = order.length - 1; i >= 0; i -= 1) {
    if (order[i]?.startsWith(`${uid}:`)) order.splice(i, 1);
  }
}