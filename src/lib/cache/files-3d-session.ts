"use client";

import type { Project } from "@/lib/types";
import { STALE } from "./stale-times";
import { normalizeProject3dState } from "@/lib/project-3d";

type Files3dEntry = {
  snapshot: ReturnType<typeof normalizeProject3dState>;
  currentFolderId: string | null;
  fetchedAt: number;
};

const byScope = new Map<string, Files3dEntry>();

export function files3dScopeKey(
  uid: string,
  projectId: string,
  clientView: boolean,
) {
  return `${uid}:${projectId}:${clientView ? "client" : "staff"}`;
}

export function peekFiles3dSession(
  uid: string,
  projectId: string,
  clientView: boolean,
): { entry: Files3dEntry; fresh: boolean } | undefined {
  const key = files3dScopeKey(uid, projectId, clientView);
  const hit = byScope.get(key);
  if (!hit) return undefined;
  const fresh = Date.now() - hit.fetchedAt < STALE.files3d;
  return { entry: hit, fresh };
}

export function setFiles3dSession(
  uid: string,
  projectId: string,
  clientView: boolean,
  project: Project,
  currentFolderId: string | null,
) {
  const key = files3dScopeKey(uid, projectId, clientView);
  byScope.set(key, {
    snapshot: normalizeProject3dState(project),
    currentFolderId,
    fetchedAt: Date.now(),
  });
}

export function patchFiles3dFromProject(
  uid: string,
  projectId: string,
  clientView: boolean,
  project: Project,
) {
  const key = files3dScopeKey(uid, projectId, clientView);
  const prev = byScope.get(key);
  byScope.set(key, {
    snapshot: normalizeProject3dState(project),
    currentFolderId: prev?.currentFolderId ?? null,
    fetchedAt: Date.now(),
  });
}

export function setFiles3dFolder(
  uid: string,
  projectId: string,
  clientView: boolean,
  folderId: string | null,
) {
  const key = files3dScopeKey(uid, projectId, clientView);
  const hit = byScope.get(key);
  if (!hit) return;
  hit.currentFolderId = folderId;
}

export function clearFiles3dForUid(uid: string) {
  const prefix = `${uid}:`;
  for (const key of [...byScope.keys()]) {
    if (key.startsWith(prefix)) byScope.delete(key);
  }
}