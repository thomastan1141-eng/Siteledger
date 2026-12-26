import { NextResponse } from "next/server";
import { authErrorResponse } from "@/lib/server/auth";
import {
  AccountCreatorAuthError,
  verifyAccountCreatorRequest,
} from "@/lib/server/account-creator-auth";
import { getAdminDb } from "@/lib/firebase-admin";
import { getProjectDisplayTitle } from "@/lib/utils";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await verifyAccountCreatorRequest(request);
    const db = getAdminDb();
    const ownedSnap = await db
      .collectionGroup("projects")
      .where("createdBy", "==", actor.uid)
      .get();

    const projects = ownedSnap.docs
      .filter((doc) => doc.ref.path.startsWith("companies/"))
      .filter((doc) => {
        const status = String(doc.data()?.status || "");
        return status !== "trashed" && status !== "purging";
      })
      .map((doc) => {
        const parts = doc.ref.path.split("/");
        const workspaceId = parts[1] || "";
        const data = doc.data();
        return {
          workspaceId,
          projectId: doc.id,
          address: getProjectDisplayTitle({
            address: (data.address as string) ?? null,
            name: (data.name as string) ?? null,
          }),
        };
      })
      .sort((a, b) => a.address.localeCompare(b.address));

    return NextResponse.json({ ok: true, projects });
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
