import { NextResponse, type NextRequest } from "next/server";
import {
  sessionCookieName,
  verifySessionToken,
} from "@/auth/session";

const publicPaths = new Set([
  "/login",
  "/signup",
  "/api/auth/login",
  "/api/auth/signup",
  "/api/auth/logout",
  "/api/auth/session",
  "/api/v1/health",
  "/api/v1/vobiz/answer",
  "/api/v1/vobiz/hangup",
  "/api/v1/vobiz/stream-status",
]);

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isPublic = publicPaths.has(pathname);
  const bridgeAuthorized =
    Boolean(process.env["VOICE_STUDIO_BRIDGE_SECRET"]) &&
    request.headers.get("x-voice-studio-bridge-token") ===
      process.env["VOICE_STUDIO_BRIDGE_SECRET"];
  if (bridgeAuthorized) return NextResponse.next();
  const session = await verifySessionToken(
    request.cookies.get(sessionCookieName)?.value,
  );

  if ((pathname === "/login" || pathname === "/signup") && session) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  if (isPublic || pathname.startsWith("/_next/")) {
    return NextResponse.next();
  }
  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "authentication_required" },
        { status: 401 },
      );
    }
    const login = new URL("/login", request.url);
    login.searchParams.set("next", pathname);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!favicon.ico|robots.txt|sitemap.xml).*)"],
};
