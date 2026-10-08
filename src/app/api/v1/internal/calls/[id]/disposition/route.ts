import { z } from "zod";
import { operationsStore } from "@/server/operations-store";

const inputSchema = z.object({
  kind: z.enum([
    "appointment",
    "qualified",
    "follow_up",
    "not_interested",
    "completed",
  ]),
  confidence: z.number().min(0).max(1),
  evidence: z.string().trim().min(1).max(240),
});

export async function POST(
  request: Request,
  { params }: { readonly params: Promise<{ readonly id: string }> },
) {
  const expected = process.env["VOICE_STUDIO_BRIDGE_SECRET"]?.trim();
  if (
    !expected ||
    request.headers.get("x-voice-studio-bridge-token") !== expected
  ) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const payload: unknown = await request.json().catch(() => null);
  const input = inputSchema.safeParse(payload);
  if (!input.success) {
    return Response.json({ error: "invalid_disposition" }, { status: 400 });
  }
  const { id } = await params;
  const call = operationsStore.recordConversationDisposition({
    providerCallId: id,
    disposition: input.data.kind,
    confidence: input.data.confidence,
  });
  if (!call) {
    return Response.json({ error: "call_not_found" }, { status: 404 });
  }
  return Response.json({ data: call });
}
