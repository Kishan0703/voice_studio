import { NextResponse } from "next/server";
import { createSessionToken, sessionCookieName } from "@/auth/session";
import { authStore, signupInputSchema } from "@/server/auth-store";
import { isSameOriginMutation } from "@/server/auth-guard";

export async function POST(request: Request) {
  if (!isSameOriginMutation(request)) {
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  }
  const payload: unknown = await request.json().catch(() => null);
  const input = signupInputSchema.safeParse(payload);
  if (!input.success) {
    return Response.json(
      { error: "invalid_signup", details: input.error.flatten() },
      { status: 400 },
    );
  }
  try {
    const user = authStore.createUser(input.data);
    const token = await createSessionToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    const response = NextResponse.json({ data: user }, { status: 201 });
    response.cookies.set(sessionCookieName, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
      priority: "high",
    });
    return response;
  } catch (error: unknown) {
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "account_creation_failed",
      },
      { status: 409 },
    );
  }
}
