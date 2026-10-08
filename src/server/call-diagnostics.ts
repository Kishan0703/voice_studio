import { randomUUID } from "node:crypto";
import type {
  CallDiagnosticEvent,
  CreateCallDiagnosticEvent,
} from "@/domain/voice-studio";

const MAX_EVENTS = 200;

interface DiagnosticsGlobal {
  events?: CallDiagnosticEvent[];
}

const diagnosticsGlobal = globalThis as typeof globalThis & DiagnosticsGlobal;

function events(): CallDiagnosticEvent[] {
  diagnosticsGlobal.events ??= [];
  return diagnosticsGlobal.events;
}

export const callDiagnostics = {
  list(limit = 60): readonly CallDiagnosticEvent[] {
    return events().slice(-Math.max(1, Math.min(limit, MAX_EVENTS))).reverse();
  },

  record(input: CreateCallDiagnosticEvent): CallDiagnosticEvent {
    const event: CallDiagnosticEvent = {
      ...input,
      id: randomUUID(),
      at: new Date().toISOString(),
    };
    const current = events();
    current.push(event);
    if (current.length > MAX_EVENTS) {
      current.splice(0, current.length - MAX_EVENTS);
    }
    return event;
  },
};
