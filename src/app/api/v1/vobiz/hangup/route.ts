import { operationsStore } from "@/server/operations-store";
import { validateVobizCallback } from "@/server/vobiz";
import {
  callbackContactPhone,
  callbackDirection,
  callbackOutcome,
  parseVobizCallback,
} from "@/server/vobiz-callback";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!validateVobizCallback(request)) {
    return Response.json({ error: "invalid_signature" }, { status: 403 });
  }

  const payload = await parseVobizCallback(request).catch(() => null);
  if (!payload) {
    return Response.json({ error: "invalid_callback" }, { status: 400 });
  }

  operationsStore.recordCallEnded({
    providerCallId: payload.CallUUID,
    contactPhone: callbackContactPhone(payload),
    direction: callbackDirection(payload),
    outcome: callbackOutcome(payload),
    ...(payload.StartTime ? { startedAt: payload.StartTime } : {}),
    ...(payload.EndTime ? { endedAt: payload.EndTime } : {}),
    ...(payload.Duration === undefined
      ? {}
      : { durationSeconds: payload.Duration }),
  });

  return Response.json({ status: "received" });
}
