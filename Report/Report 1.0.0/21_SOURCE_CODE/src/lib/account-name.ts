export const ACCOUNT_TITLES = ["Mr", "Mrs", "Ms", "Miss", "Dr"] as const;

export type AccountTitle = (typeof ACCOUNT_TITLES)[number];

export function parseAccountTitle(raw: unknown): AccountTitle | null {
  const value = String(raw || "").trim();
  if (!value) return null;
  const match = ACCOUNT_TITLES.find(
    (title) => title.toLowerCase() === value.toLowerCase(),
  );
  return match ?? null;
}

export function validateAccountName(raw: unknown): string {
  const value = String(raw || "").trim();
  if (!value) {
    throw new Error("Name is required.");
  }
  if (value.length > 120) {
    throw new Error("Name must be 120 characters or fewer.");
  }
  return value;
}

export function buildDisplayName(
  title: AccountTitle | string | null | undefined,
  name: string,
): string {
  const trimmedName = name.trim();
  const trimmedTitle = String(title || "").trim();
  if (trimmedTitle && trimmedName) return `${trimmedTitle} ${trimmedName}`;
  return trimmedName;
}

export function formatManagedAccountNameLabel(input: {
  title?: string | null;
  name?: string | null;
  displayName?: string | null;
  email?: string | null;
}): string {
  const name = String(input.name || "").trim();
  const title = String(input.title || "").trim();
  if (name) return buildDisplayName(title || null, name);
  const displayName = String(input.displayName || "").trim();
  if (displayName) return displayName;
  return String(input.email || "").trim() || "—";
}

export function formatCreatedDateLabel(
  createdAt: string | null | undefined,
): string {
  if (!createdAt) return "—";
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return "—";
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const year = date.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

export type ManagedAccountStatusLabel =
  | "Active"
  | "Inactive"
  | "Unknown"
  | "Provisioning failed";

export function resolveManagedAccountStatusLabel(input: {
  provisioningStatus?: string | null;
  profileActive?: boolean | null;
  authDisabled?: boolean | null;
}): ManagedAccountStatusLabel {
  const provisioning = String(input.provisioningStatus || "complete");
  if (provisioning === "failed") return "Provisioning failed";
  if (provisioning !== "complete") return "Unknown";

  const profileActive = input.profileActive !== false;
  const authDisabled = Boolean(input.authDisabled);

  if (profileActive && !authDisabled) return "Active";
  if (!profileActive && authDisabled) return "Inactive";

  return "Unknown";
}
