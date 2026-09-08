import { NextResponse } from "next/server";
import { authErrorResponse } from "@/lib/server/auth";
import {
  AccountCreatorAuthError,
  verifyAccountCreatorRequest,
} from "@/lib/server/account-creator-auth";
import { parseManagedAccountRole } from "@/lib/server/managed-accounts";
import {
  ManagedAccountUpdateError,
  updateManagedAccountRole,
} from "@/lib/server/update-managed-account";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ uid: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await verifyAccountCreatorRequest(request);
    const { uid } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;
    const role = parseManagedAccountRole(body.role);

    const account = await updateManagedAccountRole({
      actorUid: actor.uid,
      targetUid: String(uid || "").trim(),
      role,
    });

    return NextResponse.json({ ok: true, account });
  } catch (err) {
    if (err instanceof AccountCreatorAuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    if (err instanceof ManagedAccountUpdateError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    const { status, message } = authErrorResponse(err);
    return NextResponse.json({ error: message }, { status });
  }
}
