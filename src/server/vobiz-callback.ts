import { z } from "zod";
import type {
  CallDirection,
  CallOutcome,
} from "@/domain/voice-studio";

const callbackSchema = z.object({
  Event: z.string().optional(),
  CallUUID: z.string().min(1),
  From: z.string().optional().default("Unknown"),
  To: z.string().optional().default("Unknown"),
  Status: z.string().optional().default("completed"),
  Duration: z.coerce.number().int().nonnegative().optional(),
  StartTime: z.string().optional(),
  EndTime: z.string().optional(),
  Direction: z.string().optional(),
});

export type VobizCallback = z.infer<typeof callbackSchema>;

export async function parseVobizCallback(
  request: Request,
): Promise<VobizCallback> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const payload: unknown = await request.json();
    return callbackSchema.parse(payload);
  }

  const form = await request.formData();
  return callbackSchema.parse(Object.fromEntries(form.entries()));
}

export function callbackDirection(payload: VobizCallback): CallDirection {
  return payload.Direction?.toLowerCase().includes("outbound")
    ? "outbound"
    : "inbound";
}

export function callbackContactPhone(payload: VobizCallback): string {
  return callbackDirection(payload) === "outbound"
    ? payload.To
    : payload.From;
}

export function callbackOutcome(payload: VobizCallback): CallOutcome {
  const status = payload.Status.toLowerCase().replaceAll("-", "_");
  if (status.includes("busy")) return "busy";
  if (status.includes("no_answer")) return "no_answer";
  if (status.includes("missed")) return "missed";
  if (
    status.includes("fail") ||
    status.includes("cancel") ||
    status.includes("reject")
  ) {
    return "failed";
  }
  return "completed";
}
