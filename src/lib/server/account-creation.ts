import "server-only";

/**
 * Admin Create Account module toggle (server).
 * Default on — set ACCOUNT_CREATION_ENABLED=false to disable.
 */
export function isAccountCreationEnabled(): boolean {
  const raw = process.env.ACCOUNT_CREATION_ENABLED;
  if (raw === undefined || raw === "") return true;
  return raw === "1" || raw.toLowerCase() === "true";
}
