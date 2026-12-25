import { getFirebaseAuth } from "@/lib/firebase";
import type { ManagedAccountStatusLabel } from "@/lib/account-name";

export type ManagedAccountRole = "admin" | "staff" | "client";

export type AllocatableProject = {
  workspaceId: string;
  projectId: string;
  address: string;
};

export type ManagedAccountSummary = {
  uid: string;
  email: string;
  title: string | null;
  name: string | null;
  displayName: string;
  nameLabel: string;
  role: ManagedAccountRole;
  active: boolean;
  authDisabled: boolean;
  provisioningStatus: string;
  createdAt: string | null;
  statusLabel: ManagedAccountStatusLabel;
  allocatedProjects: Array<{
    workspaceId: string;
    projectId: string;
    address: string;
  }>;
};

export type CreateManagedAccountInput = {
  title?: string | null;
  name: string;
  email: string;
  password: string;
  role: ManagedAccountRole;
  projectAllocations: Array<{ workspaceId: string; projectId: string }>;
};

async function authedJson<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const current = getFirebaseAuth().currentUser;
  if (!current) throw new Error("Please sign in again.");
  const token = await current.getIdToken();
  const res = await fetch(path, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || "Request failed.");
  }
  return data;
}

export async function fetchAllocatableProjects(): Promise<AllocatableProject[]> {
  const data = await authedJson<{ projects: AllocatableProject[] }>(
    "/api/admin/users/allocatable-projects",
  );
  return data.projects || [];
}

export async function fetchManagedAccounts(): Promise<ManagedAccountSummary[]> {
  const data = await authedJson<{ accounts: ManagedAccountSummary[] }>(
    "/api/admin/users/list",
  );
  return data.accounts || [];
}

export async function createManagedAccountViaApi(
  input: CreateManagedAccountInput,
) {
  return authedJson<{
    ok: boolean;
    uid: string;
    email: string;
    displayName: string;
    role: ManagedAccountRole;
    allocatedProjects: AllocatableProject[];
  }>("/api/admin/users/create", {
    method: "POST",
    body: JSON.stringify({
      title: input.title || null,
      name: input.name.trim(),
      email: input.email.trim(),
      password: input.password,
      role: input.role,
      projectAllocations: input.projectAllocations,
    }),
  });
}

export async function updateManagedAccountRoleViaApi(
  uid: string,
  role: ManagedAccountRole,
) {
  const data = await authedJson<{ account: ManagedAccountSummary }>(
    `/api/admin/users/${uid}/role`,
    {
      method: "PATCH",
      body: JSON.stringify({ role }),
    },
  );
  return data.account;
}

export async function updateManagedAccountStatusViaApi(
  uid: string,
  active: boolean,
) {
  const data = await authedJson<{ account: ManagedAccountSummary }>(
    `/api/admin/users/${uid}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ active }),
    },
  );
  return data.account;
}

export async function deleteManagedAccountViaApi(
  uid: string,
  confirmEmail: string,
) {
  return authedJson<{ ok: boolean; uid: string; email: string }>(
    `/api/admin/users/${uid}/delete`,
    {
      method: "POST",
      body: JSON.stringify({ confirmEmail }),
    },
  );
}

/** @deprecated */
export const createClientAccountViaApi = createManagedAccountViaApi;
