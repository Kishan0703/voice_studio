import { updateAgentInputSchema } from "@/domain/voice-studio";
import { operationsStore } from "@/server/operations-store";
import { authorizeWorkspaceRequest } from "@/server/auth-guard";

export async function PATCH(
  request: Request,
  { params }: { readonly params: Promise<{ readonly id: string }> },
) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  const payload: unknown = await request.json().catch(() => null);
  const input = updateAgentInputSchema.safeParse(payload);
  if (!input.success) {
    return Response.json(
      { error: "invalid_request", details: input.error.flatten() },
      { status: 400 },
    );
  }
  const { id } = await params;
  try {
    const agent = operationsStore.updateAgent(id, input.data);
    if (!agent) {
      return Response.json({ error: "agent_not_found" }, { status: 404 });
    }
    return Response.json({ data: agent });
  } catch (error: unknown) {
    return Response.json(
      {
        error: "invalid_agent_configuration",
        message: error instanceof Error ? error.message : "Invalid configuration",
      },
      { status: 422 },
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { readonly params: Promise<{ readonly id: string }> },
) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  const { id } = await params;
  if (!operationsStore.deleteAgent(id)) {
    return Response.json(
      { error: "agent_not_found_or_in_use" },
      { status: 409 },
    );
  }
  return new Response(null, { status: 204 });
}
