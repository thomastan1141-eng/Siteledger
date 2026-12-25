/**
 * Public self-service signup toggle (client-safe).
 * Default off — set NEXT_PUBLIC_SIGNUP_ENABLED=true to restore /signup flow.
 * This does not disable Firebase Auth sign-up at the platform level.
 */
export function isPublicSignupEnabled(): boolean {
  const raw = process.env.NEXT_PUBLIC_SIGNUP_ENABLED;
  if (raw === undefined || raw === "") return false;
  return raw === "1" || raw.toLowerCase() === "true";
}
