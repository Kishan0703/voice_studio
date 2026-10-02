import {
  readSessionTokenFromCookieHeader,
  verifySessionToken,
  type SessionPayload,
} from "@/auth/session";

export async function getRequestSession(
  request: Request,
): Promise<SessionPayload | null> {
  const bridgeSecret = process.env["VOICE_STUDIO_BRIDGE_SECRET"]?.trim();
  if (
    bridgeSecret &&
    request.headers.get("x-voice-studio-bridge-token") === bridgeSecret
  ) {
    return {
      userId: "voice-media-bridge",
      email: "bridge@voice-studio.internal",
      name: "Voice media bridge",
      role: "owner",
      expiresAt: Date.now() + 60_000,
    };
  }
  return verifySessionToken(
    readSessionTokenFromCookieHeader(request.headers.get("cookie")),
  );
}

export async function authorizeWorkspaceRequest(
  request: Request,
): Promise<Response | null> {
  return (await getRequestSession(request))
    ? null
    : Response.json({ error: "authentication_required" }, { status: 401 });
}

export function isSameOriginMutation(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
