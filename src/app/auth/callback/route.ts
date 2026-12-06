import type { NextRequest } from "next/server";
import { handleAuthCallback } from "@/modules/auth/callback";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handleAuthCallback(request);
}
