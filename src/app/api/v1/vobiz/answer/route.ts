import { operationsStore } from "@/server/operations-store";
import {
  callbackContactPhone,
  callbackDirection,
  parseVobizCallback,
} from "@/server/vobiz-callback";
import {
  createMediaAccessToken,
  getPublicRequestUrl,
  validateVobizCallback,
} from "@/server/vobiz";

export const runtime = "nodejs";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export async function POST(request: Request) {
  if (!validateVobizCallback(request)) {
    return Response.json({ error: "invalid_signature" }, { status: 403 });
  }

  const configuredMediaStreamUrl = process.env["VOICE_STUDIO_MEDIA_STREAM_URL"];
  if (!configuredMediaStreamUrl?.startsWith("wss://")) {
    return Response.json(
      {
        error: "media_stream_not_configured",
        message:
          "VOICE_STUDIO_MEDIA_STREAM_URL must be a production wss:// endpoint.",
      },
      { status: 503 },
    );
  }

  const payload = await parseVobizCallback(request).catch(() => null);
  if (!payload) {
    return Response.json({ error: "invalid_callback" }, { status: 400 });
  }

  const direction = callbackDirection(payload);
  const agent = operationsStore.resolveAgentForDirection(direction);
  if (!agent) {
    return new Response(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Speak>We are unable to connect your call right now. Please try again later.</Speak></Response>`,
      { status: 200, headers: { "Content-Type": "application/xml; charset=utf-8" } },
    );
  }

  operationsStore.recordCallStarted({
    providerCallId: payload.CallUUID,
    contactPhone: callbackContactPhone(payload),
    direction,
    agentId: agent.id,
    ...(payload.StartTime ? { startedAt: payload.StartTime } : {}),
  });

  const mediaStreamUrl = new URL(configuredMediaStreamUrl);
  mediaStreamUrl.searchParams.set(
    "access",
    createMediaAccessToken(payload.CallUUID),
  );

  const streamStatusUrl =
    process.env["VOICE_STUDIO_STREAM_STATUS_URL"] ??
    (() => {
      const url = getPublicRequestUrl(request);
      url.pathname = "/api/v1/vobiz/stream-status";
      return url.toString();
    })();

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-l16;rate=16000" statusCallbackUrl="${escapeXml(streamStatusUrl)}" statusCallbackMethod="POST">${escapeXml(mediaStreamUrl.toString())}</Stream>
</Response>`;

  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
