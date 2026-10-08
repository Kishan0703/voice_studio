import { operationsStore } from "@/server/operations-store";
import {
  AgentTestError,
  agentTestHistorySchema,
  runAgentTestTurn,
} from "@/server/agent-test";
import { authorizeWorkspaceRequest } from "@/server/auth-guard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const maxAudioBytes = 10 * 1024 * 1024;

export async function POST(request: Request) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  const form = await request.formData().catch(() => null);
  if (!form) {
    return Response.json({ error: "invalid_form_data" }, { status: 400 });
  }

  const agentId = form.get("agentId");
  const audio = form.get("audio");
  const rawHistory = form.get("history");

  if (
    typeof agentId !== "string" ||
    !(audio instanceof File) ||
    (rawHistory !== null && typeof rawHistory !== "string")
  ) {
    return Response.json({ error: "invalid_request" }, { status: 400 });
  }

  if (
    audio.size === 0 ||
    audio.size > maxAudioBytes ||
    (audio.type && !audio.type.startsWith("audio/"))
  ) {
    return Response.json(
      { error: "invalid_audio", message: "Use an audio file under 10 MB." },
      { status: 400 },
    );
  }

  const agent = operationsStore
    .snapshot()
    .agents.find((item) => item.id === agentId);
  if (!agent) {
    return Response.json({ error: "agent_not_found" }, { status: 404 });
  }

  let historyPayload: unknown = [];
  if (rawHistory) {
    try {
      historyPayload = JSON.parse(rawHistory);
    } catch {
      return Response.json({ error: "invalid_history" }, { status: 400 });
    }
  }
  const history = agentTestHistorySchema.safeParse(historyPayload);
  if (!history.success) {
    return Response.json({ error: "invalid_history" }, { status: 400 });
  }

  try {
    const result = await runAgentTestTurn({
      agent,
      audio,
      history: history.data,
    });
    return Response.json({ data: result });
  } catch (error: unknown) {
    if (error instanceof AgentTestError) {
      console.error(`Agent test failed: ${error.code}`);
      return Response.json(
        { error: error.code, message: error.message },
        { status: error.status },
      );
    }
    console.error("Agent test failed unexpectedly.", error);
    return Response.json(
      {
        error: "agent_test_failed",
        message: "The voice turn could not be completed.",
      },
      { status: 502 },
    );
  }
}
