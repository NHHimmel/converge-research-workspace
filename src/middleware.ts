import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

const PRIVATE_ROUTE_PREFIXES = [
  "/api/v1",
  "/dashboard",
  "/groups",
  "/projects",
  "/papers",
  "/saved",
  "/notifications",
  "/settings",
  "/onboarding",
  "/invitations",
  "/update-password",
  "/auth/reset-password",
] as const;

function isPrivateRoute(pathname: string): boolean {
  return PRIVATE_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function appendVaryCookie(headers: Headers): void {
  const existing = headers.get("Vary");
  if (!existing) {
    headers.set("Vary", "Cookie");
    return;
  }

  const values = existing
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);

  if (!values.includes("cookie")) {
    headers.set("Vary", `${existing}, Cookie`);
  }
}

export async function middleware(request: NextRequest) {
  const response = await updateSession(request);

  if (isPrivateRoute(request.nextUrl.pathname)) {
    response.headers.set("Cache-Control", "private, no-store");
    appendVaryCookie(response.headers);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
