/**
 * Identity allowed to create client accounts via the Create Account module.
 * Checked against the signed-in Firebase user's verified email — not users.role.
 */
export const ACCOUNT_CREATOR_EMAIL = (
  process.env.NEXT_PUBLIC_ACCOUNT_CREATOR_EMAIL ||
  "thomas@starryhomestead.com"
).trim().toLowerCase();

export function normalizeAccountEmail(email: string | null | undefined): string {
  return String(email || "").trim().toLowerCase();
}

export function isAccountCreatorEmail(
  email: string | null | undefined,
): boolean {
  const normalized = normalizeAccountEmail(email);
  return Boolean(normalized) && normalized === ACCOUNT_CREATOR_EMAIL;
}
