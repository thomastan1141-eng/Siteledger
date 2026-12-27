export type AccessUiSession = {
  clientsSectionOpen: boolean;
  colleaguesSectionOpen: boolean;
  expandedUserKeys: Record<string, boolean>;
};

const store = new Map<string, AccessUiSession>();

export function getAccessUiSession(uid: string): AccessUiSession | undefined {
  return store.get(uid);
}

export function setAccessUiSession(uid: string, state: AccessUiSession) {
  store.set(uid, state);
}

export function clearAccessUiSession(uid: string) {
  store.delete(uid);
}