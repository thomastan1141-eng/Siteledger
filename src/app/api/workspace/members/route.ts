import { NextResponse } from "next/server";
import { authErrorResponse, verifyAuthenticatedRequest } from "@/lib/server/auth";
import { assertWorkspaceAdmin } from "@/lib/server/invitations";
import { getAdminDb } from "@/lib/firebase-admin";
import type { WorkspaceMemberRole } from "@/lib/types";

export const runtime = "nodejs";

const COLLEAGUE_WORKSPACE_ROLES: WorkspaceMemberRole[] = [
  "OWNER",
  "ADMIN",
  "MANAGER",
  "STAFF",
  "VIEWER",
];

/** Active internal workspace colleagues for Admin project member filter. */
export async function GET(request: Request) {
  try {
    const user = await verifyAuthenticatedRequest(request);
    const url = new URL(request.url);
    const workspaceId = (url.searchParams.get("workspaceId") || "").trim();
    if (!workspaceId) {
      return NextResponse.json({ error: "workspaceId is required." }, { status: 400 });
    }
    await assertWorkspaceAdmin(user.uid, workspaceId);
    const db = getAdminDb();
    const snap = await db
      .collection(`workspaces/${workspaceId}/members`)
      .where("status", "==", "ACTIVE")
      .get();

    const byUid = new Map<
      string,
      { uid: string; displayName: string; email: string; role: string }
    >();

    for (const d of snap.docs) {
      const data = d.data() || {};
      const role = String(data.role || "") as WorkspaceMemberRole;
      if (!COLLEAGUE_WORKSPACE_ROLES.includes(role)) continue;
      if (data.status !== "ACTIVE") continue;
      const uid = d.id;
      if (uid === user.uid) continue;
      byUid.set(uid, {
        uid,
        displayName: String(data.displayName || data.email || uid),
        email: String(data.email || ""),
        role,
      });
    }

    const members = [...byUid.values()].sort((a, b) =>
      a.displayName.localeCompare(b.displayName),
    );

    return NextResponse.json({ ok: true, members });
  } catch (err) {
    const { status, message } = authErrorResponse(err);
    return NextResponse.json({ error: message }, { status });
  }
}