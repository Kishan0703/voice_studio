import {
  vobizCallRequestSchema,
  type AgentTestCallReadiness,
  type VoiceAgent,
} from "@/domain/voice-studio";
import { z } from "zod";
import { operationsStore } from "@/server/operations-store";
import {
  getVobizConfiguration,
  getVobizCredentials,
  listVobizPhoneNumbers,
  startVobizCall,
} from "@/server/vobiz";
import { getEffectiveProviderCredentials } from "@/server/provider-credentials";

function isPublicUrl(value: string | undefined, protocol: "https:" | "wss:") {
  if (!value) return false;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    return (
      url.protocol === protocol &&
      hostname !== "localhost" &&
      hostname !== "127.0.0.1" &&
      !hostname.endsWith(".example.com") &&
      hostname !== "example.com"
    );
  } catch {
    return false;
  }
}

function maskNumber(value: string | undefined): string | null {
  if (!value) return null;
  const visible = value.slice(-4);
  return `${value.startsWith("+") ? "+" : ""}••••••${visible}`;
}

export async function getAgentTestCallReadiness(): Promise<AgentTestCallReadiness> {
  const providerCredentials = getEffectiveProviderCredentials();
  const credentials = getVobizCredentials();
  const sourceNumber = providerCredentials.vobiz?.phoneNumber;
  const sourceNumberValid = Boolean(
    sourceNumber && /^\+[1-9]\d{7,14}$/.test(sourceNumber),
  );
  let sourceNumberVerified = false;

  if (credentials.configured && sourceNumberValid && sourceNumber) {
    const inventory = await listVobizPhoneNumbers(credentials).catch(() => []);
    sourceNumberVerified = inventory.some(
      (number) =>
        number.e164 === sourceNumber &&
        number.capabilities.voice &&
        number.status.toLowerCase() !== "disabled",
    );
  }

  const publicCallbacks = [
    process.env["VOICE_STUDIO_ANSWER_URL"],
    process.env["VOICE_STUDIO_HANGUP_URL"],
    process.env["VOICE_STUDIO_STREAM_STATUS_URL"],
  ].every((value) => isPublicUrl(value, "https:"));
  const mediaStream = isPublicUrl(
    process.env["VOICE_STUDIO_MEDIA_STREAM_URL"],
    "wss:",
  );
  const xmlApplication = Boolean(
    process.env["VOBIZ_APPLICATION_ID"]?.trim(),
  );
  const groqKey = process.env["GROQ_API_KEY"]?.trim();
  let groqSpeech = false;
  let groqReply = false;
  if (groqKey) {
    const modelStatus = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${groqKey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return z
          .object({
            data: z.array(z.object({ id: z.string() })),
          })
          .safeParse(await response.json());
      })
      .catch(() => null);
    groqSpeech =
      modelStatus?.success === true &&
      modelStatus.data.data.some(
        (model) => model.id === "whisper-large-v3-turbo",
      );
    groqReply =
      modelStatus?.success === true &&
      modelStatus.data.data.some((model) => model.id === "openai/gpt-oss-20b");
  }
  const deepgramKey = providerCredentials.deepgram?.apiKey;
  const deepgramFlux = deepgramKey
    ? await fetch("https://api.deepgram.com/v1/projects", {
        headers: { Authorization: `Token ${deepgramKey}` },
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      })
        .then((response) => response.ok)
        .catch(() => false)
    : false;
  const rumikVoice = Boolean(providerCredentials.rumik);
  const liveDialingEnabled =
    process.env["VOICE_STUDIO_ENABLE_LIVE_DIALING"] === "true";

  const checks = {
    credentials: credentials.configured,
    sourceNumber: sourceNumberValid,
    sourceNumberVerified,
    publicCallbacks,
    mediaStream,
    xmlApplication,
    deepgramFlux,
    groqSpeech,
    groqReply,
    rumikVoice,
    liveDialingEnabled,
  };

  return {
    ready: Object.values(checks).every(Boolean),
    sourceNumber: maskNumber(sourceNumber),
    checks,
  };
}

export async function startAgentTestCall(input: {
  readonly agent: VoiceAgent;
  readonly to: string;
}): Promise<{ readonly providerCallId: string }> {
  const readiness = await getAgentTestCallReadiness();
  const configuration = getVobizConfiguration();
  const sourceNumber =
    getEffectiveProviderCredentials().vobiz?.phoneNumber;
  if (!readiness.ready || !configuration.configured || !sourceNumber) {
    throw new Error("Phone test is not ready.");
  }

  const callInput = vobizCallRequestSchema.parse({
    agentId: input.agent.id,
    from: sourceNumber,
    to: input.to,
    intent: "customer_follow_up",
    consentReference: "agent-test-explicit-destination-confirmation",
  });
  const result = await startVobizCall(callInput, configuration);
  operationsStore.recordCallStarted({
    providerCallId: result.providerCallId,
    contactPhone: input.to,
    direction: "outbound",
    agentId: input.agent.id,
    intent: "customer_follow_up",
  });
  return result;
}
