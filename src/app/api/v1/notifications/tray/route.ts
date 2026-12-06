import { NextResponse } from "next/server";
import { requireSession } from "@/lib/authz/guards";
import { toErrorResponse } from "@/lib/errors";
import { createRequestId, logger } from "@/lib/logging/logger";
import { getNotificationTraySummary } from "@/modules/notifications/service";

export const dynamic = "force-dynamic";

export async function GET() {
  const requestId = createRequestId();
  const log = logger.withContext({
    requestId,
    route: "/api/v1/notifications/tray",
  });

  try {
    const session = await requireSession();
    const trayData = await getNotificationTraySummary(
      session.userId,
      session.email,
      session.emailVerifiedAt,
    );

    return NextResponse.json(trayData, {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store",
        Vary: "Cookie",
        "X-Request-Id": requestId,
      },
    });
  } catch (err) {
    log.warn("Notification tray request failed", { error: err });
    return toErrorResponse(err, requestId);
  }
}
