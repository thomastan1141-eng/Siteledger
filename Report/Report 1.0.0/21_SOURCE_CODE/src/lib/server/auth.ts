import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";

export type AuthenticatedUser = {
  uid: string;
  email: string | null;
  emailVerified: boolean;
};

export class InactiveAccountError extends Error {
  status = 403;
  code = "account_inactive";

  constructor(message = "Your account has been disabled.") {
    super(message);
    this.name = "InactiveAccountError";
  }
}

export type ProfileSessionOptions = {
  /** Allow requests when users/{uid} does not exist yet (first-time onboarding). */
  allowMissingProfile?: boolean;
};

export function extractBearerToken(request: Request): string {
  const authHeader = request.headers.get("authorization") || "";
  return authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
}

export function assertProfileAllowsSession(
  profile: Record<string, unknown> | undefined,
  options?: ProfileSessionOptions,
): void {
  if (!profile) {
    if (options?.allowMissingProfile) return;
    return;
  }
  if (profile.active === false) {
    throw new InactiveAccountError();
  }
  if (profile.deleted === true) {
    throw new InactiveAccountError("Your account has been deleted.");
  }
}

type VerifyBearerOptions = ProfileSessionOptions & {
  checkRevoked?: boolean;
};

/**
 * Verify Firebase ID token and reject disabled Auth users plus inactive/deleted
 * profiles. Never log the full token.
 */
export async function verifyBearerToken(
  token: string,
  options?: VerifyBearerOptions,
): Promise<AuthenticatedUser> {
  if (!token) {
    throw Object.assign(new Error("Missing auth token"), { status: 401 });
  }

  const checkRevoked = options?.checkRevoked ?? true;
  const decoded = await getAdminAuth().verifyIdToken(token, checkRevoked);
  const authUser = await getAdminAuth().getUser(decoded.uid);
  if (authUser.disabled) {
    throw new InactiveAccountError();
  }

  const profileSnap = await getAdminDb().doc(`users/${decoded.uid}`).get();
  const profile = profileSnap.exists
    ? (profileSnap.data() as Record<string, unknown>)
    : undefined;
  assertProfileAllowsSession(profile, options);

  return {
    uid: decoded.uid,
    email: decoded.email || null,
    emailVerified: Boolean(decoded.email_verified),
  };
}

/**
 * Verify Firebase ID token from Authorization: Bearer <token>.
 * Rejects disabled Auth users, revoked tokens, and inactive/deleted profiles.
 */
export async function verifyAuthenticatedRequest(
  request: Request,
): Promise<AuthenticatedUser> {
  try {
    return await verifyBearerToken(extractBearerToken(request));
  } catch (err) {
    if (err instanceof InactiveAccountError) throw err;
    const status =
      typeof err === "object" && err && "status" in err
        ? Number((err as { status?: number }).status) || 401
        : 401;
    throw Object.assign(
      new Error(
        status === 401
          ? "Invalid, expired, or revoked auth token"
          : err instanceof Error
            ? err.message
            : "Authentication failed.",
      ),
      { status },
    );
  }
}

/** Onboarding may run before users/{uid} exists; still blocks inactive/deleted. */
export async function verifyOnboardingRequest(
  request: Request,
): Promise<AuthenticatedUser> {
  try {
    return await verifyBearerToken(extractBearerToken(request), {
      allowMissingProfile: true,
    });
  } catch (err) {
    if (err instanceof InactiveAccountError) throw err;
    throw Object.assign(new Error("Invalid, expired, or revoked auth token"), {
      status: 401,
    });
  }
}

export function authErrorResponse(err: unknown) {
  const status =
    typeof err === "object" && err && "status" in err
      ? Number((err as { status?: number }).status) || 500
      : 500;
  const message =
    err instanceof Error ? err.message : "Authentication failed.";
  const code =
    err instanceof InactiveAccountError
      ? err.code
      : typeof err === "object" && err && "code" in err
        ? String((err as { code?: string }).code)
        : undefined;
  return {
    status: status === 401 || status === 403 ? status : 500,
    message:
      status === 401 || status === 403
        ? message
        : "We could not verify your session. Please sign in again.",
    code,
  };
}
