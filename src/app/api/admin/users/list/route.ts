import { NextResponse } from "next/server";
import { authErrorResponse } from "@/lib/server/auth";
import {
  AccountCreatorAuthError,
  verifyAccountCreatorRequest,
} from "@/lib/server/account-creator-auth";
import { listManagedAccounts } from "@/lib/server/create-managed-account";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await verifyAccountCreatorRequest(request);
    const accounts = await listManagedAccounts();
    return NextResponse.json({ ok: true, accounts });
  } catch (err) {
    if (err instanceof AccountCreatorAuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    const { status, message } = authErrorResponse(err);
    return NextResponse.json({ error: message }, { status });
  }
}
