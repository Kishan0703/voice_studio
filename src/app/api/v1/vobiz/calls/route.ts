import { vobizCallRequestSchema } from "@/domain/voice-studio";
import { operationsStore } from "@/server/operations-store";
import { getVobizConfiguration, startVobizCall } from "@/server/vobiz";
import { authorizeWorkspaceRequest } from "@/server/auth-guard";

export async function POST(request: Request) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  const payload: unknown = await request.json().catch(() => null);
  const input = vobizCallRequestSchema.safeParse(payload);
  if (!input.success) {
    return Response.json(
      { error: "invalid_request", details: input.error.flatten() },
      { status: 400 },
    );
  }

  const configuration = getVobizConfiguration();
  if (!configuration.configured) {
    return Response.json(
      { error: "dialing_locked", message: configuration.reason },
      { status: 503 },
    );
  }

  try {
    operationsStore.assertOutboundAllowed({
      agentId: input.data.agentId,
      phone: input.data.to,
      intent: input.data.intent,
    });
    const result = await startVobizCall(input.data, configuration);
    operationsStore.recordCallStarted({
      providerCallId: result.providerCallId,
      contactPhone: input.data.to,
      direction: "outbound",
      agentId: input.data.agentId,
      intent: input.data.intent,
    });
    return Response.json({ data: result }, { status: 201 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown provider error";
    const policyErrors = new Set([
      "agent_not_found",
      "agent_not_live_for_outbound",
      "outbound_intent_not_allowed",
      "contact_suppressed",
      "attempt_limit_reached",
      "outside_calling_window",
    ]);
    return Response.json(
      {
        error: policyErrors.has(message) ? "outbound_policy_blocked" : "provider_error",
        message,
      },
      { status: policyErrors.has(message) ? 422 : 502 },
    );
  }
}
