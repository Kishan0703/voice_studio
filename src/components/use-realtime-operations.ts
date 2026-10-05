"use client";

import { useEffect, useState } from "react";
import {
  operationsSnapshotSchema,
  type OperationsSnapshot,
} from "@/domain/voice-studio";

export type RealtimeStatus = "connecting" | "live" | "reconnecting" | "error";

const initialSnapshot: OperationsSnapshot = {
  version: 0,
  generatedAt: new Date(0).toISOString(),
  provider: {
    vobizConfigured: false,
    mediaStreamConfigured: false,
    liveDialingEnabled: false,
  },
  metrics: {
    activeAgents: 0,
    callsToday: 0,
    connectedCalls: 0,
    connectionRate: 0,
    appointments: 0,
    activeCalls: 0,
  },
  hourlyVolume: [],
  pipelines: [],
  agents: [],
  leads: [],
  calls: [],
};

export function useRealtimeOperations(): {
  readonly snapshot: OperationsSnapshot;
  readonly status: RealtimeStatus;
} {
  const [snapshot, setSnapshot] =
    useState<OperationsSnapshot>(initialSnapshot);
  const [status, setStatus] = useState<RealtimeStatus>("connecting");

  useEffect(() => {
    let active = true;
    const applyPayload = (payload: unknown) => {
      const parsed = operationsSnapshotSchema.safeParse(payload);
      if (active && parsed.success) {
        setSnapshot(parsed.data);
      }
      return parsed.success;
    };

    void fetch("/api/v1/realtime/snapshot", { cache: "no-store" })
      .then(async (response) => {
        const payload: unknown = await response.json();
        if (
          !applyPayload(
            (payload as { readonly data?: unknown } | null)?.data,
          )
        ) {
          throw new Error("Invalid realtime snapshot");
        }
      })
      .catch(() => {
        if (active) setStatus("error");
      });

    const source = new EventSource("/api/v1/realtime/stream");
    source.onopen = () => {
      if (active) setStatus("live");
    };
    source.addEventListener("snapshot", (event) => {
      try {
        const payload: unknown = JSON.parse((event as MessageEvent).data);
        if (!applyPayload(payload) && active) setStatus("error");
      } catch {
        if (active) setStatus("error");
      }
    });
    source.onerror = () => {
      if (active) setStatus("reconnecting");
    };

    return () => {
      active = false;
      source.close();
    };
  }, []);

  return { snapshot, status };
}
