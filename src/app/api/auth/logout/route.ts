import { NextResponse } from "next/server";
import { sessionCookieName } from "@/auth/session";
import { isSameOriginMutation } from "@/server/auth-guard";

export async function POST(request: Request) {
  if (!isSameOriginMutation(request)) {
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  }
  const response = NextResponse.json({ status: "signed_out" });
  response.cookies.set(sessionCookieName, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}
