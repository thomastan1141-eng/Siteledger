import "server-only";

import type { UserRole } from "@/lib/types";

/** Accounts provisioned via Account Management (not self-signup). */
export function isManagedProvisionedAccount(
  data: Record<string, unknown> | null | undefined,
): boolean {
  return data?.accountSource === "admin_created";
}

export function isManagedStaffRole(
  data: Record<string, unknown> | null | undefined,
): boolean {
  return isManagedProvisionedAccount(data) && data?.role === "staff";
}

export function isManagedAdminRole(
  data: Record<string, unknown> | null | undefined,
): boolean {
  return isManagedProvisionedAccount(data) && data?.role === "admin";
}

export type ManagedAccountRole = "admin" | "staff" | "client";

export function parseManagedAccountRole(raw: unknown): ManagedAccountRole {
  const value = String(raw || "staff").trim().toLowerCase();
  if (value === "admin") return "admin";
  if (value === "staff") return "staff";
  if (value === "client") return "client";
  const err = new Error("Role must be admin, staff, or client.");
  throw Object.assign(err, { status: 400, code: "invalid_role" });
}

export function projectPresetForManagedRole(
  role: ManagedAccountRole,
): "EDITOR" | "VIEW_ONLY" {
  return role === "admin" ? "EDITOR" : "VIEW_ONLY";
}

export function grantAccessForManagedRole(role: ManagedAccountRole): {
  inviteType: "CLIENT" | "COLLEAGUE";
  colleaguePreset: "EDITOR" | "VIEW_ONLY" | null;
} {
  if (role === "client") {
    return { inviteType: "CLIENT", colleaguePreset: null };
  }
  if (role === "admin") {
    return { inviteType: "COLLEAGUE", colleaguePreset: "EDITOR" };
  }
  return { inviteType: "COLLEAGUE", colleaguePreset: "VIEW_ONLY" };
}

export async function loadAccountProfile(uid: string) {
  const { getAdminDb } = await import("@/lib/firebase-admin");
  const snap = await getAdminDb().doc(`users/${uid}`).get();
  return snap.exists ? (snap.data() as Record<string, unknown>) : null;
}

export async function assertManagedAccountMayCreateProject(uid: string) {
  const profile = await loadAccountProfile(uid);
  if (isManagedProvisionedAccount(profile)) {
    throw Object.assign(
      new Error("Managed accounts cannot create projects."),
      { status: 403, code: "managed_account_forbidden" },
    );
  }
}

export async function assertManagedAccountMayManageUsers(uid: string) {
  const profile = await loadAccountProfile(uid);
  if (isManagedProvisionedAccount(profile)) {
    throw Object.assign(
      new Error("Managed accounts cannot manage user accounts."),
      { status: 403, code: "managed_account_forbidden" },
    );
  }
}

export function normalizeUserRoleForDisplay(role: unknown): UserRole {
  const value = String(role || "staff").toLowerCase();
  if (value === "admin" || value === "staff" || value === "client") {
    return value as UserRole;
  }
  return "staff";
}
