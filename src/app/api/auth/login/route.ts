import { NextResponse } from "next/server";
import { createSessionToken, sessionCookieName } from "@/auth/session";
import { authStore, loginInputSchema } from "@/server/auth-store";
import { isSameOriginMutation } from "@/server/auth-guard";

const attempts = new Map<string, { count: number; resetAt: number }>();

export async function POST(request: Request) {
  if (!isSameOriginMutation(request)) {
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  }
  const client =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local-client";
  const now = Date.now();
  const current = attempts.get(client);
  if (current && current.resetAt > now && current.count >= 5) {
    return Response.json(
      { error: "too_many_attempts" },
      { status: 429, headers: { "Retry-After": "900" } },
    );
  }
  const payload: unknown = await request.json().catch(() => null);
  const input = loginInputSchema.safeParse(payload);
  if (!input.success) {
    return Response.json({ error: "invalid_credentials" }, { status: 401 });
  }
  const user = authStore.authenticate(input.data);
  if (!user) {
    attempts.set(client, {
      count: current && current.resetAt > now ? current.count + 1 : 1,
      resetAt: now + 15 * 60 * 1000,
    });
    return Response.json({ error: "invalid_credentials" }, { status: 401 });
  }
  attempts.delete(client);
  const token = await createSessionToken({
    userId: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    expiresAt: now + 7 * 24 * 60 * 60 * 1000,
  });
  const response = NextResponse.json({ data: user });
  response.cookies.set(sessionCookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
    priority: "high",
  });
  return response;
}
