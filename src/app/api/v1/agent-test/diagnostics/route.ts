import {
  callDiagnosticsResponseSchema,
  createCallDiagnosticEventSchema,
} from "@/domain/voice-studio";
import { callDiagnostics } from "@/server/call-diagnostics";
import { authorizeWorkspaceRequest } from "@/server/auth-guard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  if (request.headers.has("cf-connecting-ip")) {
    return Response.json({ error: "local_access_only" }, { status: 403 });
  }
  const limit = Number.parseInt(new URL(request.url).searchParams.get("limit") ?? "60", 10);
  return Response.json({
    data: callDiagnosticsResponseSchema.parse({
      items: callDiagnostics.list(Number.isFinite(limit) ? limit : 60),
    }),
  });
}

export async function POST(request: Request) {
  const expectedToken = process.env["VOICE_STUDIO_BRIDGE_SECRET"]?.trim();
  const suppliedToken = request.headers.get("x-voice-studio-bridge-token");
  if (!expectedToken || suppliedToken !== expectedToken) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const payload: unknown = await request.json().catch(() => null);
  const event = createCallDiagnosticEventSchema.safeParse(payload);
  if (!event.success) {
    return Response.json(
      { error: "invalid_event", details: event.error.flatten() },
      { status: 400 },
    );
  }

  return Response.json(
    { data: callDiagnostics.record(event.data) },
    { status: 201 },
  );
}
