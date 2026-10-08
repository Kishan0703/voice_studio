import {
  getVobizConfiguration,
  getVobizCredentials,
} from "@/server/vobiz";
import { operationsStore } from "@/server/operations-store";

export function GET() {
  const vobiz = getVobizConfiguration();
  const credentials = getVobizCredentials();
  const snapshot = operationsStore.snapshot();
  return Response.json({
    status: "ok",
    service: "voice-studio",
    realtime: "sse",
    stateVersion: snapshot.version,
    integrations: {
      vobiz: credentials.configured ? "authenticated" : "missing",
      liveDialing: vobiz.configured ? "enabled" : "locked",
      mediaStream: snapshot.provider.mediaStreamConfigured
        ? "configured"
        : "missing",
    },
  });
}
