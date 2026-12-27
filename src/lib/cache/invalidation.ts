import { appMemoryCache } from "./memory-cache";
import { clearMediaBlobCache } from "@/lib/media/blob-cache";
import { clearProjectOverviewForUser } from "./project-overview-cache";
import { clearProjectsListSession } from "./projects-list-session";
import { clearAccessUiSession } from "./access-ui-session";
import { clearCalendarCacheForUid } from "./calendar-memory-cache";
import { clearFiles3dForUid } from "./files-3d-session";

let cacheGeneration = 0;

export function bumpCacheGeneration() {
  cacheGeneration += 1;
  return cacheGeneration;
}

export function getCacheGeneration() {
  return cacheGeneration;
}

export function invalidateProjectDirectory(uid: string) {
  appMemoryCache.invalidateByScope(`uid:${uid}:projects:`);
}

export function invalidateProjectScoped(
  uid: string,
  workspaceId: string,
  projectId: string,
) {
  appMemoryCache.invalidateByScope(
    `uid:${uid}:ws:${workspaceId}:project:${projectId}:`,
  );
  appMemoryCache.invalidateByScope(`uid:${uid}:projects:`);
}

export function clearAllUserCaches(uid?: string) {
  bumpCacheGeneration();
  if (uid) {
    appMemoryCache.invalidateByScope(`uid:${uid}:`);
    clearProjectOverviewForUser(uid);
    clearProjectsListSession(uid);
    clearAccessUiSession(uid);
    clearCalendarCacheForUid(uid);
    clearFiles3dForUid(uid);
  } else {
    appMemoryCache.clear();
  }
  clearMediaBlobCache();
}