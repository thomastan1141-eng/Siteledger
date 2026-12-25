import { NextResponse } from "next/server";
import { authErrorResponse } from "@/lib/server/auth";
import {
  AccountCreatorAuthError,
  verifyAccountCreatorRequest,
} from "@/lib/server/account-creator-auth";
import {
  ManagedAccountError,
  createManagedAccount,
  parseManagedAccountRole,
  rejectUnexpectedCreateAccountFields,
} from "@/lib/server/create-managed-account";

export const runtime = "nodejs";

function parseAllocations(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const workspaceId = String(
        (item as { workspaceId?: string }).workspaceId || "",
      ).trim();
      const projectId = String(
        (item as { projectId?: string }).projectId || "",
      ).trim();
      if (!workspaceId || !projectId) return null;
      return { workspaceId, projectId };
    })
    .filter(Boolean) as Array<{ workspaceId: string; projectId: string }>;
}

export async function POST(request: Request) {
  try {
    const actor = await verifyAccountCreatorRequest(request);

    const body = (await request.json()) as Record<string, unknown>;
    rejectUnexpectedCreateAccountFields(body);

    const email = String(body.email || "").trim();
    const password = String(body.password || "");
    const title = body.title ? String(body.title).trim() : null;
    const name = body.name ? String(body.name).trim() : null;
    const displayName = body.displayName
      ? String(body.displayName).trim()
      : null;
    const role = parseManagedAccountRole(body.role || "staff");
    const projectAllocations = parseAllocations(body.projectAllocations);

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required.", code: "missing_fields" },
        { status: 400 },
      );
    }

    const result = await createManagedAccount({
      actorUid: actor.uid,
      email,
      password,
      title,
      name,
      displayName,
      role,
      projectAllocations,
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AccountCreatorAuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    if (err instanceof ManagedAccountError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    const status =
      typeof err === "object" && err && "status" in err
        ? Number((err as { status?: number }).status) || 500
        : 500;
    if (status === 400) {
      return NextResponse.json(
        {
          error: err instanceof Error ? err.message : "Invalid request.",
          code:
            typeof err === "object" && err && "code" in err
              ? String((err as { code?: string }).code)
              : "invalid_request",
        },
        { status: 400 },
      );
    }
    const { status: authStatus, message } = authErrorResponse(err);
    return NextResponse.json({ error: message }, { status: authStatus });
  }
}
