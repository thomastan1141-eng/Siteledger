import { NextResponse } from "next/server";
import { authErrorResponse } from "@/lib/server/auth";
import {
  AccountCreatorAuthError,
  verifyAccountCreatorRequest,
} from "@/lib/server/account-creator-auth";
import {
  ManagedAccountDeleteError,
  deleteManagedAccount,
} from "@/lib/server/delete-managed-account";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ uid: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const actor = await verifyAccountCreatorRequest(request);
    const { uid } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;
    const confirmEmail = String(body.confirmEmail || "").trim();

    const result = await deleteManagedAccount({
      actorUid: actor.uid,
      targetUid: String(uid || "").trim(),
      confirmEmail,
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AccountCreatorAuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    if (err instanceof ManagedAccountDeleteError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    const { status, message } = authErrorResponse(err);
    return NextResponse.json({ error: message }, { status });
  }
}
