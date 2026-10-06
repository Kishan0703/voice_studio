import { createAgentInputSchema } from "@/domain/voice-studio";
import { operationsStore } from "@/server/operations-store";
import { authorizeWorkspaceRequest } from "@/server/auth-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  return Response.json({ data: operationsStore.snapshot().agents });
}

export async function POST(request: Request) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  const payload: unknown = await request.json().catch(() => null);
  const input = createAgentInputSchema.safeParse(payload);
  if (!input.success) {
    return Response.json(
      { error: "invalid_request", details: input.error.flatten() },
      { status: 400 },
    );
  }

  const agent = operationsStore.createAgent(input.data);
  return Response.json({ data: agent }, { status: 201 });
}
