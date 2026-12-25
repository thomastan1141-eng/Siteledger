/**
 * Admin Create Account module toggle (client-safe).
 * Default on — set NEXT_PUBLIC_ACCOUNT_CREATION_ENABLED=false to disable.
 */
export function isAccountCreationEnabled(): boolean {
  const raw = process.env.NEXT_PUBLIC_ACCOUNT_CREATION_ENABLED;
  if (raw === undefined || raw === "") return true;
  return raw === "1" || raw.toLowerCase() === "true";
}

/** Admin-provisioned clients skip the email verification gate in the app. */
export function isAdminProvisionedClient(
  profile: { accountSource?: string; emailVerified?: boolean } | null | undefined,
): boolean {
  return (
    profile?.accountSource === "admin_created" &&
    profile?.emailVerified === true
  );
}

/** Clients created from Project Access with a temporary password. */
export function isAccessProvisionedClient(
  profile: { accountSource?: string; emailVerified?: boolean } | null | undefined,
): boolean {
  return (
    profile?.accountSource === "access_provisioned" &&
    profile?.emailVerified === true
  );
}
