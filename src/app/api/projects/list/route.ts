import { NextResponse } from "next/server";
import {
  authErrorResponse,
  verifyAuthenticatedRequest,
} from "@/lib/server/auth";
import {
  assertWorkspaceAdmin,
} from "@/lib/server/invitations";
import {
  PROJECT_PAGE_SIZE,
  decodePageCursor,
  listProjectsDiscoveryPage,
  listProjectsForUser,
  listWorkspaceProjectsPage,
} from "@/lib/server/project-directory";
import { matchesProjectSearchFields } from "@/lib/server/project-search";

export const runtime = "nodejs";

/**
 * Project discovery — paginated or full directory (selectors).
 * Query: scope=full | paginated (default), cursor, workspaceId, createdBy, search, mode=workspace
 */
export async function GET(request: Request) {
  try {
    const user = await verifyAuthenticatedRequest(request);
    if (!user.emailVerified) {
      return NextResponse.json({ error: "Email not verified." }, { status: 403 });
    }

    const url = new URL(request.url);
    const scope = url.searchParams.get("scope") || "page";
    const search = (url.searchParams.get("search") || "").trim();
    const workspaceId = (url.searchParams.get("workspaceId") || "").trim();
    const createdBy = (url.searchParams.get("createdBy") || "").trim();
    const mode = url.searchParams.get("mode") || "discovery";
    const includeShareCounts =
      url.searchParams.get("includeShareCounts") === "1";

    if (scope === "full") {
      const projects = await listProjectsForUser(user.uid, {
        includeShareCounts,
      });
      const filtered = search
        ? projects.filter((p) => matchesProjectSearchFields(p, search))
        : projects;
      return NextResponse.json({
        ok: true,
        scope: "full",
        projects: filtered,
      });
    }

    if (mode === "workspace" && workspaceId) {
      await assertWorkspaceAdmin(user.uid, workspaceId);
      const cursor = decodePageCursor(url.searchParams.get("cursor"));
      const createdByUid =
        createdBy === "me"
          ? user.uid
          : createdBy && createdBy !== "all"
            ? createdBy
            : null;

      const page = await listWorkspaceProjectsPage({
        actorUid: user.uid,
        workspaceId,
        cursor: cursor && "lastCreatedAt" in cursor ? cursor : null,
        createdByUid,
        includeShareCounts,
      });

      const filtered = search
        ? page.projects.filter((p) => matchesProjectSearchFields(p, search))
        : page.projects;

      return NextResponse.json({
        ok: true,
        projects: filtered,
        pageSize: PROJECT_PAGE_SIZE,
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
        mode: "workspace",
        workspaceId,
        createdBy: createdBy || "all",
      });
    }

    if (search) {
      const projects = await listProjectsForUser(user.uid, {
        includeShareCounts: false,
      });
      const filtered = projects.filter((p) =>
        matchesProjectSearchFields(p, search),
      );
      return NextResponse.json({
        ok: true,
        scope: "search",
        projects: filtered,
        pageSize: filtered.length,
        nextCursor: null,
        hasMore: false,
      });
    }

    const cursor = decodePageCursor(url.searchParams.get("cursor"));
    const page = await listProjectsDiscoveryPage({
      uid: user.uid,
      cursor:
        cursor && "sharedIndex" in cursor
          ? cursor
          : { owned: null, sharedIndex: 0, ownedOffset: 0 },
      includeShareCounts,
    });

    return NextResponse.json({
      ok: true,
      projects: page.projects,
      pageSize: PROJECT_PAGE_SIZE,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      mode: "discovery",
    });
  } catch (err) {
    const { status, message } = authErrorResponse(err);
    return NextResponse.json({ error: message }, { status });
  }
}