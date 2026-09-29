// Coarse route-level gating (Next 16 "proxy" convention, formerly middleware).
// Identity for fine authorization is re-derived inside each route handler via
// currentUser() — request headers are NOT trusted.

import { NextResponse, type NextRequest } from "next/server";
import { verifyToken } from "@/lib/auth/jwt";

const PUBLIC_PATHS = new Set([
  "/",
  "/login",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/dev-login",
  "/api/auth/password-login",
]);

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (
    PUBLIC_PATHS.has(pathname) ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  // Cron endpoints are invoked by an external scheduler with x-cron-secret;
  // they have no session cookie and authenticate themselves in-route.
  if (pathname.startsWith("/api/cron")) {
    return NextResponse.next();
  }

  // Telegram webhook for group collection: public path, self-authenticated via
  // the per-source secret header checked in-route (Phase 4, design.md §3.1).
  if (pathname.startsWith("/api/group-report/webhook")) {
    return NextResponse.next();
  }

  const token = req.cookies.get("session")?.value;
  const user = token ? await verifyToken(token) : null;

  if (!user) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", req.url));
  }

  // /settings/* is admin-only (bot binding, user management).
  if (pathname.startsWith("/settings") && user.role !== "ADMIN") {
    return NextResponse.redirect(new URL("/posts", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
