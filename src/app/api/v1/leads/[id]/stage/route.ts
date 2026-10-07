import { pipelineStageIdSchema } from "@/domain/voice-studio";
import { operationsStore } from "@/server/operations-store";
import { authorizeWorkspaceRequest } from "@/server/auth-guard";

export async function PATCH(
  request: Request,
  { params }: { readonly params: Promise<{ readonly id: string }> },
) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  const payload: unknown = await request.json().catch(() => null);
  const body = payload as {
    readonly stage?: unknown;
    readonly expectedRevision?: unknown;
    readonly reason?: unknown;
  } | null;
  const input = pipelineStageIdSchema.safeParse(body?.stage);
  if (!input.success) {
    return Response.json({ error: "invalid_stage" }, { status: 400 });
  }

  const { id } = await params;
  let lead;
  try {
    lead = operationsStore.moveLead(id, input.data, {
      ...(typeof body?.expectedRevision === "number"
        ? { expectedRevision: body.expectedRevision }
        : {}),
      reason:
        typeof body?.reason === "string" && body.reason.trim()
          ? body.reason.trim()
          : "Moved manually from the pipeline",
    });
  } catch (error: unknown) {
    const code = error instanceof Error ? error.message : "invalid_transition";
    return Response.json(
      { error: code },
      { status: code === "stale_lead_revision" ? 409 : 422 },
    );
  }
  if (!lead) {
    return Response.json({ error: "lead_not_found" }, { status: 404 });
  }
  return Response.json({ data: lead });
}
