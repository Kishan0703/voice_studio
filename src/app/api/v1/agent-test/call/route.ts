import {
  agentTestCallRequestSchema,
  agentTestCallReadinessSchema,
} from "@/domain/voice-studio";
import {
  getAgentTestCallReadiness,
  startAgentTestCall,
} from "@/server/agent-test-call";
import { operationsStore } from "@/server/operations-store";
import { authorizeWorkspaceRequest } from "@/server/auth-guard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  const readiness = await getAgentTestCallReadiness();
  return Response.json({
    data: agentTestCallReadinessSchema.parse(readiness),
  });
}

export async function POST(request: Request) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  const payload: unknown = await request.json().catch(() => null);
  const input = agentTestCallRequestSchema.safeParse(payload);
  if (!input.success) {
    return Response.json(
      { error: "invalid_request", details: input.error.flatten() },
      { status: 400 },
    );
  }

  const agent = operationsStore
    .snapshot()
    .agents.find((item) => item.id === input.data.agentId);
  if (!agent) {
    return Response.json({ error: "agent_not_found" }, { status: 404 });
  }

  const readiness = await getAgentTestCallReadiness();
  if (!readiness.ready) {
    return Response.json(
      {
        error: "phone_test_not_ready",
        message: "Complete every phone readiness check before dialing.",
        data: readiness,
      },
      { status: 503 },
    );
  }

  try {
    const result = await startAgentTestCall({
      agent,
      to: input.data.to,
    });
    return Response.json({ data: result }, { status: 201 });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "The test call could not start.";
    return Response.json(
      { error: "provider_error", message },
      { status: 502 },
    );
  }
}
