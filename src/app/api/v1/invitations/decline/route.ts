import { NextResponse } from "next/server";
import { requireSession } from "@/lib/authz/guards";
import { toErrorResponse, validationError } from "@/lib/errors";
import { assertSameOrigin } from "@/lib/http/origin";
import { createRequestId, logger } from "@/lib/logging/logger";
import { formatZodErrors } from "@/lib/validation/primitives";
import { invitationTokenBodySchema } from "@/modules/groups/schemas";
import { declineInvitationByToken } from "@/modules/groups/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    route: "/api/v1/invitations/decline",
  });

  try {
    assertSameOrigin(request);
    const session = await requireSession({ requireVerifiedEmail: true });

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      throw validationError("Invalid JSON request body");
    }

    const parsed = invitationTokenBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      throw validationError(
        "Invalid invitation token payload",
        formatZodErrors(parsed.error),
      );
    }

    const result = await declineInvitationByToken(parsed.data.token, session);

    return NextResponse.json(
      {
        data: result,
        requestId,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
          "X-Request-Id": requestId,
        },
      },
    );
  } catch (err) {
    log.warn("Invitation decline request failed", { error: err });
    return toErrorResponse(err, requestId);
  }
}
