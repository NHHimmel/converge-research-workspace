import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { createRequestId, logger } from "@/lib/logging/logger";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

type DatabaseHealthState = "unconfigured" | "reachable" | "unreachable";

export async function GET() {
  const requestId = createRequestId();
  const log = logger.withContext({ requestId, route: "/api/v1/health" });

  let database: DatabaseHealthState = "unconfigured";

  if (isSupabaseConfigured()) {
    try {
      const admin = createAdminSupabaseClient();
      const { error } = await admin
        .from("groups")
        .select("id", { head: true })
        .limit(1);

      if (error) {
        database = "unreachable";
        log.warn("Health check database probe returned an error", {
          errorCode: (error as { code?: string }).code ?? "UNKNOWN",
        });
      } else {
        database = "reachable";
      }
    } catch (err) {
      database = "unreachable";
      log.error("Health check database probe failed", { error: err });
    }
  } else {
    log.debug("Health check running with Supabase unconfigured");
  }

  const httpStatus = database === "unreachable" ? 503 : 200;

  return NextResponse.json(
    {
      status: "ok",
      database,
      timestamp: new Date().toISOString(),
      requestId,
    },
    {
      status: httpStatus,
      headers: {
        "Cache-Control": "private, no-store",
        Vary: "Cookie",
        "X-Request-Id": requestId,
      },
    },
  );
}
