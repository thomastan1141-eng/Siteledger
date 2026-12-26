import "server-only";

import {
  buildDisplayName,
  parseAccountTitle,
  validateAccountName,
} from "@/lib/account-name";
import { ManagedAccountError } from "@/lib/server/create-managed-account";

export function resolveManagedPersonFields(input: {
  title?: unknown;
  name?: unknown;
  displayName?: unknown;
  email: string;
}): { title: string | null; name: string; displayName: string } {
  const rawName = String(input.name || "").trim();
  if (rawName) {
    const name = validateAccountName(rawName);
    const title = parseAccountTitle(input.title);
    if (input.title && String(input.title).trim() && !title) {
      throw new ManagedAccountError(
        "Title must be Mr, Mrs, Ms, Miss, or Dr.",
        400,
        "invalid_title",
      );
    }
    return {
      title,
      name,
      displayName: buildDisplayName(title, name),
    };
  }

  const legacyDisplayName = String(input.displayName || "").trim();
  if (legacyDisplayName) {
    return {
      title: null,
      name: legacyDisplayName,
      displayName: legacyDisplayName,
    };
  }

  throw new ManagedAccountError("Name is required.", 400, "missing_name");
}
