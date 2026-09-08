import { NextResponse } from "next/server";
import {
  authErrorResponse,
  verifyAuthenticatedRequest,
} from "@/lib/server/auth";

/**
 * One-way Personal → Company organization migration.
 *
 * Contract (enforced here when enabled):
 * - Only PERSONAL → COMPANY is allowed (never COMPANY → PERSONAL).
 * - Projects, journal, media, purchases, schedule move with the org.
 * - Previous personal org becomes MIGRATED/ARCHIVED.
 * - Leaving a company removes access only — company data stays.
 * - Must run with Admin SDK; clients cannot rewrite organizationId.
 *
 * Full invitation-driven transfer is not enabled yet; this endpoint
 * rejects unsafe directions and documents the security boundary.
 */
export async function POST(request: Request) {
  try {
    await verifyAuthenticatedRequest(request);
    const body = (await request.json().catch(() => ({}))) as {
      direction?: string;
      sourceOrganizationId?: string;
      targetOrganizationId?: string;
    };

    if (body.direction === "COMPANY_TO_PERSONAL") {
      return NextResponse.json(
        {
          error:
            "Company data cannot be transferred into a personal organization.",
        },
        { status: 403 },
      );
    }

    return NextResponse.json(
      {
        error:
          "Personal-to-company migration is not enabled yet. Accept company invitations when that flow is released.",
      },
      { status: 501 },
    );
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth.status === 401 || auth.status === 403) {
      return NextResponse.json(
        { error: auth.message, code: auth.code },
        { status: auth.status },
      );
    }
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
}
