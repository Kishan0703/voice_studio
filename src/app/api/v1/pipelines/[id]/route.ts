import { updatePipelineInputSchema } from "@/domain/voice-studio";
import { operationsStore } from "@/server/operations-store";
import { authorizeWorkspaceRequest } from "@/server/auth-guard";

export async function PUT(
  request: Request,
  { params }: { readonly params: Promise<{ readonly id: string }> },
) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  const payload: unknown = await request.json().catch(() => null);
  const input = updatePipelineInputSchema.safeParse(payload);
  if (!input.success) {
    return Response.json(
      { error: "invalid_request", details: input.error.flatten() },
      { status: 400 },
    );
  }
  const { id } = await params;
  try {
    const pipeline = operationsStore.updatePipeline(id, input.data);
    if (!pipeline) {
      return Response.json({ error: "pipeline_not_found" }, { status: 404 });
    }
    return Response.json({ data: pipeline });
  } catch (error: unknown) {
    const code = error instanceof Error ? error.message : "pipeline_update_failed";
    return Response.json(
      { error: code },
      { status: code === "stale_pipeline_revision" ? 409 : 422 },
    );
  }
}
