import "server-only";

import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import {
  assertProfileAllowsSession,
  type AuthenticatedUser,
} from "@/lib/server/auth";
import {
  ACCOUNT_CREATOR_EMAIL,
  normalizeAccountEmail,
} from "@/lib/account-creator";
import { isAccountCreationEnabled } from "@/lib/server/account-creation";

export class AccountCreatorAuthError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 403, code = "forbidden") {
    super(message);
    this.name = "AccountCreatorAuthError";
    this.status = status;
    this.code = code;
  }
}

/**
 * Only the configured account-creator email may provision client accounts.
 * Requires a verified Firebase ID token email — never users/{uid}.role.
 */
export function assertAccountCreator(user: AuthenticatedUser): void {
  if (!isAccountCreationEnabled()) {
    throw new AccountCreatorAuthError(
      "Account creation is currently disabled.",
      403,
      "account_creation_disabled",
    );
  }
  if (!user.emailVerified) {
    throw new AccountCreatorAuthError(
      "Verify your email before creating accounts.",
      403,
      "email_not_verified",
    );
  }
  const email = normalizeAccountEmail(user.email);
  if (!email) {
    throw new AccountCreatorAuthError(
      "Your account has no email address.",
      403,
      "missing_email",
    );
  }
  if (email !== ACCOUNT_CREATOR_EMAIL) {
    throw new AccountCreatorAuthError(
      "You are not authorized to create accounts.",
      403,
      "not_account_creator",
    );
  }
}

/**
 * Verify Bearer token for account creation: revoked tokens, disabled Auth users,
 * and inactive Firestore profiles are rejected before creator email checks.
 */
export async function verifyAccountCreatorRequest(
  request: Request,
): Promise<AuthenticatedUser> {
  if (!isAccountCreationEnabled()) {
    throw new AccountCreatorAuthError(
      "Account creation is currently disabled.",
      403,
      "account_creation_disabled",
    );
  }

  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  if (!token) {
    throw Object.assign(new Error("Missing auth token"), { status: 401 });
  }

  const auth = getAdminAuth();
  let decoded;
  try {
    decoded = await auth.verifyIdToken(token, true);
  } catch {
    throw Object.assign(new Error("Invalid, expired, or revoked auth token"), {
      status: 401,
    });
  }

  const authUser = await auth.getUser(decoded.uid);
  if (authUser.disabled) {
    throw new AccountCreatorAuthError(
      "Your account has been disabled.",
      403,
      "actor_disabled",
    );
  }

  const profileSnap = await getAdminDb().doc(`users/${decoded.uid}`).get();
  try {
    assertProfileAllowsSession(
      profileSnap.exists
        ? (profileSnap.data() as Record<string, unknown>)
        : undefined,
    );
  } catch {
    throw new AccountCreatorAuthError(
      "Your account has been disabled.",
      403,
      "actor_inactive",
    );
  }

  const user: AuthenticatedUser = {
    uid: decoded.uid,
    email: decoded.email || null,
    emailVerified: Boolean(decoded.email_verified),
  };
  assertAccountCreator(user);
  return user;
}
