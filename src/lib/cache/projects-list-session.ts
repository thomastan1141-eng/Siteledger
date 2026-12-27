export type ProjectsListSession = {
  query: string;
  searchApplied: string;
  pageIndex: number;
  cursorStack: (string | null)[];
  memberFilter: string;
  scrollY: number;
};

const store = new Map<string, ProjectsListSession>();

function key(uid: string, audience: "client" | "staff") {
  return `${uid}:${audience}`;
}

export function getProjectsListSession(
  uid: string,
  audience: "client" | "staff",
): ProjectsListSession | undefined {
  return store.get(key(uid, audience));
}

export function setProjectsListSession(
  uid: string,
  audience: "client" | "staff",
  session: ProjectsListSession,
) {
  store.set(key(uid, audience), session);
}

export function clearProjectsListSession(uid: string) {
  for (const k of [...store.keys()]) {
    if (k.startsWith(`${uid}:`)) store.delete(k);
  }
}