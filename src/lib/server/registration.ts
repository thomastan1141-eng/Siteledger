import "server-only";

/**
 * Public self-service signup toggle (server).
 * Default off — set SIGNUP_ENABLED=true to allow /api/onboarding workspace provisioning.
 */
export function isPublicSignupEnabled(): boolean {
  const raw = process.env.SIGNUP_ENABLED;
  if (raw === undefined || raw === "") return false;
  return raw === "1" || raw.toLowerCase() === "true";
}
