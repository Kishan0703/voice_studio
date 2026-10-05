import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
  callRecordSchema,
  createAgentInputSchema,
  defaultAgentPolicy,
  defaultCrmMappings,
  defaultPipeline,
  defaultWorkflow,
  leadSchema,
  pipelineDefinitionSchema,
  updateAgentInputSchema,
  updatePipelineInputSchema,
  voiceAgentSchema,
  type CallDirection,
  type CallOutcome,
  type CallRecord,
  type CreateAgentInput,
  type Lead,
  type OperationsSnapshot,
  type OutboundIntent,
  type PipelineDefinition,
  type PipelineStage,
  type UpdateAgentInput,
  type UpdatePipelineInput,
  type VoiceAgent,
} from "@/domain/voice-studio";
import { getVobizConfiguration } from "@/server/vobiz";
import { getEffectiveProviderCredentials } from "@/server/provider-credentials";

const persistedStateSchema = z.object({
  version: z.number().int().nonnegative(),
  schemaVersion: z.literal(2).default(2),
  pipelines: z.array(pipelineDefinitionSchema).min(1).default([defaultPipeline]),
  agents: z.array(voiceAgentSchema),
  leads: z.array(leadSchema),
  calls: z.array(callRecordSchema),
});

type PersistedState = z.infer<typeof persistedStateSchema>;
type SnapshotListener = (snapshot: OperationsSnapshot) => void;

export interface CallStartedInput {
  readonly providerCallId: string;
  readonly contactPhone: string;
  readonly direction: CallDirection;
  readonly startedAt?: string;
  readonly agentId?: string | null;
  readonly intent?: OutboundIntent | null;
}

export interface CallEndedInput extends CallStartedInput {
  readonly endedAt?: string;
  readonly durationSeconds?: number;
  readonly outcome: CallOutcome;
}

function statePath(): string {
  return join(process.cwd(), ".voice-studio", "operations.json");
}

function emptyState(): PersistedState {
  return {
    version: 0,
    schemaVersion: 2,
    pipelines: [defaultPipeline],
    agents: [],
    leads: [],
    calls: [],
  };
}

function loadState(): PersistedState {
  const path = statePath();
  if (!existsSync(path)) return emptyState();

  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!parsed || typeof parsed !== "object") {
      throw new Error("The operations state is not an object.");
    }
    const legacy = parsed as Record<string, unknown>;
    return persistedStateSchema.parse({
      ...legacy,
      schemaVersion: 2,
      pipelines: legacy["pipelines"] ?? [defaultPipeline],
    });
  } catch (error: unknown) {
    console.error("Voice Studio could not read its operations state.", error);
    throw new Error(
      "Voice Studio refused to start with an invalid operations state. The file was not overwritten.",
      { cause: error },
    );
  }
}

function isToday(iso: string): boolean {
  const date = new Date(iso);
  const now = new Date();
  return (
    date.getUTCFullYear() === now.getUTCFullYear() &&
    date.getUTCMonth() === now.getUTCMonth() &&
    date.getUTCDate() === now.getUTCDate()
  );
}

function isConnectedOutcome(outcome: CallOutcome): boolean {
  return !["missed", "failed", "busy", "no_answer", "in_progress"].includes(
    outcome,
  );
}

function createHourlyVolume(calls: readonly CallRecord[]) {
  const now = new Date();
  return Array.from({ length: 12 }, (_, index) => {
    const hour = new Date(now);
    hour.setUTCMinutes(0, 0, 0);
    hour.setUTCHours(hour.getUTCHours() - (11 - index));
    const nextHour = new Date(hour.getTime() + 60 * 60 * 1000);
    const value = calls.filter((call) => {
      const started = new Date(call.startedAt);
      return (
        started >= hour &&
        started < nextHour &&
        isConnectedOutcome(call.outcome)
      );
    }).length;

    return {
      label: `${String(hour.getUTCHours()).padStart(2, "0")}:00`,
      value,
    };
  });
}

class OperationsStore {
  private state: PersistedState = loadState();
  private readonly listeners = new Set<SnapshotListener>();

  snapshot(): OperationsSnapshot {
    const providerCredentials = getEffectiveProviderCredentials();
    const callsToday = this.state.calls.filter((call) =>
      isToday(call.startedAt),
    );
    const connectedCalls = callsToday.filter((call) =>
      isConnectedOutcome(call.outcome),
    ).length;
    const finishedCalls = callsToday.filter(
      (call) => call.outcome !== "in_progress",
    ).length;
    const agents = this.state.agents.map((agent) => {
      const agentCalls = callsToday.filter(
        (call) => call.agentId === agent.id,
      );
      const completedAgentCalls = agentCalls.filter(
        (call) => call.outcome !== "in_progress",
      );
      const successfulAgentCalls = completedAgentCalls.filter((call) =>
        ["appointment", "qualified"].includes(call.outcome),
      );

      return {
        ...agent,
        phoneNumber:
          agent.phoneNumber ??
          providerCredentials.vobiz?.phoneNumber ??
          null,
        callsToday: agentCalls.length,
        successRate:
          completedAgentCalls.length === 0
            ? 0
            : successfulAgentCalls.length / completedAgentCalls.length,
      };
    });

    const vobiz = getVobizConfiguration();
    return {
      version: this.state.version,
      generatedAt: new Date().toISOString(),
      provider: {
        vobizConfigured: Boolean(providerCredentials.vobiz),
        mediaStreamConfigured: Boolean(
          process.env["VOICE_STUDIO_MEDIA_STREAM_URL"],
        ),
        liveDialingEnabled: vobiz.configured,
      },
      metrics: {
        activeAgents: agents.filter((agent) => agent.status === "live").length,
        callsToday: callsToday.length,
        connectedCalls,
        connectionRate:
          finishedCalls === 0 ? 0 : connectedCalls / finishedCalls,
        appointments: callsToday.filter(
          (call) => call.outcome === "appointment",
        ).length,
        activeCalls: callsToday.filter(
          (call) => call.outcome === "in_progress",
        ).length,
      },
      hourlyVolume: createHourlyVolume(callsToday),
      pipelines: this.state.pipelines.map((pipeline) => ({
        ...pipeline,
        stages: [...pipeline.stages],
      })),
      agents,
      leads: [...this.state.leads],
      calls: [...this.state.calls].sort(
        (a, b) =>
          new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
      ),
    };
  }

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  resolveAgentForDirection(direction: CallDirection): VoiceAgent | null {
    const compatible = this.state.agents.filter(
      (agent) =>
        agent.status !== "paused" &&
        (agent.direction === direction || agent.direction === "both"),
    );
    return (
      compatible.find((agent) => agent.status === "live") ??
      (compatible.length === 1 ? compatible[0] : null) ??
      null
    );
  }

  assertOutboundAllowed(input: {
    readonly agentId: string;
    readonly phone: string;
    readonly intent: OutboundIntent;
  }): VoiceAgent {
    const agent = this.state.agents.find((item) => item.id === input.agentId);
    if (!agent) throw new Error("agent_not_found");
    if (
      agent.status !== "live" ||
      (agent.direction !== "outbound" && agent.direction !== "both")
    ) {
      throw new Error("agent_not_live_for_outbound");
    }
    if (!agent.policy.allowedOutboundIntents.includes(input.intent)) {
      throw new Error("outbound_intent_not_allowed");
    }
    const normalizedPhone = input.phone.replace(/[^\d+]/g, "");
    const lead = this.state.leads.find(
      (item) => item.phone.replace(/[^\d+]/g, "") === normalizedPhone,
    );
    if (lead?.suppressed) throw new Error("contact_suppressed");
    if ((lead?.attempts ?? 0) >= agent.policy.maxOutboundAttempts) {
      throw new Error("attempt_limit_reached");
    }
    const localHour = Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: agent.policy.callingTimezone,
        hour: "2-digit",
        hourCycle: "h23",
      }).format(new Date()),
    );
    if (
      localHour < agent.policy.callingWindowStartHour ||
      localHour >= agent.policy.callingWindowEndHour
    ) {
      throw new Error("outside_calling_window");
    }
    return agent;
  }

  createAgent(input: CreateAgentInput): VoiceAgent {
    const parsed = createAgentInputSchema.parse(input);
    const agent: VoiceAgent = {
      id: crypto.randomUUID(),
      name: parsed.name,
      templateId: parsed.templateId,
      purpose: parsed.purpose,
      status: "draft",
      direction: parsed.direction,
      runtimeId: "byok-modular",
      phoneNumber: null,
      callsToday: 0,
      successRate: 0,
      pipelineId: "default",
      policy: defaultAgentPolicy,
      workflow: [...defaultWorkflow],
      crm: {
        createLeadOnInbound: true,
        entryStageId: "new",
        mappings: [...defaultCrmMappings],
      },
    };
    this.state.agents.push(agent);
    this.commit();
    return agent;
  }

  updateAgent(agentId: string, input: UpdateAgentInput): VoiceAgent | null {
    const parsed = updateAgentInputSchema.parse(input);
    const index = this.state.agents.findIndex((agent) => agent.id === agentId);
    const current = this.state.agents[index];
    if (!current) return null;

    const pipelineId = parsed.pipelineId ?? current.pipelineId;
    const pipeline = this.state.pipelines.find((item) => item.id === pipelineId);
    if (!pipeline) {
      throw new Error("The selected pipeline does not exist.");
    }
    const crm = parsed.crm ?? current.crm;
    const stageIds = new Set(pipeline.stages.map((stage) => stage.id));
    if (
      !stageIds.has(crm.entryStageId) ||
      crm.mappings.some((mapping) => !stageIds.has(mapping.stageId))
    ) {
      throw new Error("The agent CRM mapping references an unknown stage.");
    }

    const updated = voiceAgentSchema.parse({
      ...current,
      ...parsed,
      pipelineId,
      crm,
    });
    this.state.agents[index] = updated;
    this.commit();
    return updated;
  }

  deleteAgent(agentId: string): boolean {
    if (this.state.leads.some((lead) => lead.agentId === agentId)) {
      return false;
    }
    const initialLength = this.state.agents.length;
    this.state.agents = this.state.agents.filter(
      (agent) => agent.id !== agentId,
    );
    if (this.state.agents.length === initialLength) return false;
    this.commit();
    return true;
  }

  moveLead(
    leadId: string,
    stage: PipelineStage,
    options: {
      readonly expectedRevision?: number;
      readonly reason?: string;
      readonly source?: "manual" | "call_rule" | "agent_proposal";
      readonly callId?: string | null;
    } = {},
  ): Lead | null {
    const index = this.state.leads.findIndex((lead) => lead.id === leadId);
    const lead = this.state.leads[index];
    if (!lead) return null;
    if (
      options.expectedRevision !== undefined &&
      lead.revision !== options.expectedRevision
    ) {
      throw new Error("stale_lead_revision");
    }
    const pipeline = this.state.pipelines.find(
      (item) => item.id === lead.pipelineId,
    );
    if (!pipeline?.stages.some((item) => item.id === stage)) {
      throw new Error("invalid_pipeline_stage");
    }
    if (lead.stage === stage) return lead;

    const updated: Lead = {
      ...lead,
      stage,
      lastActivity: new Date().toISOString(),
      revision: lead.revision + 1,
      history: [
        ...lead.history,
        {
          id: crypto.randomUUID(),
          fromStageId: lead.stage,
          toStageId: stage,
          source: options.source ?? "manual",
          reason: options.reason ?? "Stage changed",
          callId: options.callId ?? null,
          createdAt: new Date().toISOString(),
        },
      ].slice(-100),
    };
    this.state.leads[index] = updated;
    this.commit();
    return updated;
  }

  updatePipeline(
    pipelineId: string,
    input: UpdatePipelineInput,
  ): PipelineDefinition | null {
    const parsed = updatePipelineInputSchema.parse(input);
    const index = this.state.pipelines.findIndex(
      (pipeline) => pipeline.id === pipelineId,
    );
    const current = this.state.pipelines[index];
    if (!current) return null;
    if (current.revision !== parsed.expectedRevision) {
      throw new Error("stale_pipeline_revision");
    }

    const nextStageIds = new Set(parsed.stages.map((stage) => stage.id));
    const occupiedStageIds = new Set(
      this.state.leads
        .filter((lead) => lead.pipelineId === pipelineId)
        .map((lead) => lead.stage),
    );
    if ([...occupiedStageIds].some((stageId) => !nextStageIds.has(stageId))) {
      throw new Error("stage_has_leads");
    }

    const updated = pipelineDefinitionSchema.parse({
      id: current.id,
      name: parsed.name,
      defaultStageId: parsed.defaultStageId,
      stages: parsed.stages,
      revision: current.revision + 1,
    });
    this.state.pipelines[index] = updated;

    this.state.agents = this.state.agents.map((agent) => {
      if (agent.pipelineId !== pipelineId) return agent;
      const mappings = agent.crm.mappings.filter((mapping) =>
        nextStageIds.has(mapping.stageId),
      );
      return {
        ...agent,
        crm: {
          ...agent.crm,
          entryStageId: nextStageIds.has(agent.crm.entryStageId)
            ? agent.crm.entryStageId
            : updated.defaultStageId,
          mappings,
        },
      };
    });
    this.commit();
    return updated;
  }

  private upsertLeadForCall(input: CallStartedInput): Lead | null {
    const agent = input.agentId
      ? this.state.agents.find((item) => item.id === input.agentId)
      : this.state.agents.find(
          (item) =>
            item.status === "live" &&
            (item.direction === input.direction || item.direction === "both"),
        );
    if (!agent) return null;
    if (input.direction === "inbound" && !agent.crm.createLeadOnInbound) {
      return null;
    }
    const normalizedPhone = input.contactPhone.replace(/[^\d+]/g, "");
    const existing = this.state.leads.find(
      (lead) =>
        lead.pipelineId === agent.pipelineId &&
        lead.phone.replace(/[^\d+]/g, "") === normalizedPhone,
    );
    if (existing) {
      const index = this.state.leads.findIndex((lead) => lead.id === existing.id);
      const next = {
        ...existing,
        agentId: agent.id,
        attempts: existing.attempts + 1,
        lastActivity: new Date().toISOString(),
      };
      this.state.leads[index] = next;
      return next;
    }

    const entryStage =
      input.direction === "outbound" &&
      this.state.pipelines
        .find((pipeline) => pipeline.id === agent.pipelineId)
        ?.stages.some((stage) => stage.id === "attempting")
        ? "attempting"
        : agent.crm.entryStageId;
    const lead = leadSchema.parse({
      id: crypto.randomUUID(),
      name: input.contactPhone,
      company: "",
      phone: input.contactPhone,
      stage: entryStage,
      pipelineId: agent.pipelineId,
      agentId: agent.id,
      intent: input.intent ?? "new_inbound_lead",
      lastActivity: new Date().toISOString(),
      attempts: 1,
      note:
        input.direction === "inbound"
          ? "Created from an inbound call"
          : "Created from an outbound call",
      revision: 0,
      history: [
        {
          id: crypto.randomUUID(),
          fromStageId: null,
          toStageId: entryStage,
          source: "call_rule",
          reason: "Call created this CRM record",
          callId: input.providerCallId,
          createdAt: new Date().toISOString(),
        },
      ],
      suppressed: false,
    });
    this.state.leads.push(lead);
    return lead;
  }

  recordCallStarted(input: CallStartedInput): CallRecord {
    const existing = this.state.calls.find(
      (call) => call.providerCallId === input.providerCallId,
    );
    if (existing) {
      if (!existing.agentId && input.agentId) {
        const index = this.state.calls.findIndex((call) => call.id === existing.id);
        const lead = this.upsertLeadForCall(input);
        const merged = {
          ...existing,
          agentId: input.agentId,
          intent: existing.intent ?? input.intent ?? null,
          leadId: existing.leadId ?? lead?.id ?? null,
        };
        this.state.calls[index] = merged;
        this.commit();
        return merged;
      }
      return existing;
    }

    const lead = this.upsertLeadForCall(input);

    const call: CallRecord = {
      id: crypto.randomUUID(),
      providerCallId: input.providerCallId,
      contactName: null,
      company: null,
      contactPhone: input.contactPhone,
      agentId: input.agentId ?? null,
      direction: input.direction,
      outcome: "in_progress",
      startedAt: input.startedAt ?? new Date().toISOString(),
      endedAt: null,
      durationSeconds: 0,
      sentiment: null,
      intent: input.intent ?? null,
      leadId: lead?.id ?? null,
      businessDisposition: null,
      dispositionConfidence: null,
    };
    this.state.calls.push(call);
    this.commit();
    return call;
  }

  recordCallEnded(input: CallEndedInput): CallRecord {
    const existingIndex = this.state.calls.findIndex(
      (call) => call.providerCallId === input.providerCallId,
    );
    const endedAt = input.endedAt ?? new Date().toISOString();
    const existing =
      existingIndex >= 0 ? this.state.calls[existingIndex] : undefined;
    const startedAt = existing?.startedAt ?? input.startedAt ?? endedAt;
    const durationSeconds =
      input.durationSeconds ??
      Math.max(
        0,
        Math.round(
          (new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000,
        ),
      );

    const call: CallRecord = {
      id: existing?.id ?? crypto.randomUUID(),
      providerCallId: input.providerCallId,
      contactName: existing?.contactName ?? null,
      company: existing?.company ?? null,
      contactPhone: existing?.contactPhone ?? input.contactPhone,
      agentId: existing?.agentId ?? input.agentId ?? null,
      direction: existing?.direction ?? input.direction,
      outcome:
        existing?.businessDisposition &&
        (existing.dispositionConfidence ?? 0) >= 0.72
          ? existing.businessDisposition
          : input.outcome,
      startedAt,
      endedAt,
      durationSeconds,
      sentiment: existing?.sentiment ?? null,
      intent: existing?.intent ?? input.intent ?? null,
      leadId: existing?.leadId ?? null,
      businessDisposition: existing?.businessDisposition ?? null,
      dispositionConfidence: existing?.dispositionConfidence ?? null,
    };

    if (existingIndex >= 0) {
      this.state.calls[existingIndex] = call;
    } else {
      this.state.calls.push(call);
    }
    const linkedLead = call.leadId
      ? this.state.leads.find((lead) => lead.id === call.leadId)
      : undefined;
    const agent = call.agentId
      ? this.state.agents.find((item) => item.id === call.agentId)
      : undefined;
    const mapping = agent?.crm.mappings.find(
      (item) => item.disposition === call.outcome,
    );
    if (
      linkedLead &&
      mapping?.mode === "automatic" &&
      linkedLead.stage !== mapping.stageId
    ) {
      this.moveLead(linkedLead.id, mapping.stageId, {
        source: "call_rule",
        callId: call.id,
        reason: `Validated call outcome: ${call.outcome}`,
      });
      return call;
    }
    this.commit();
    return call;
  }

  recordConversationDisposition(input: {
    readonly providerCallId: string;
    readonly disposition:
      | "appointment"
      | "qualified"
      | "follow_up"
      | "not_interested"
      | "completed";
    readonly confidence: number;
  }): CallRecord | null {
    const index = this.state.calls.findIndex(
      (call) => call.providerCallId === input.providerCallId,
    );
    const current = this.state.calls[index];
    if (!current) return null;
    const updated = callRecordSchema.parse({
      ...current,
      businessDisposition: input.disposition,
      dispositionConfidence: Math.max(0, Math.min(1, input.confidence)),
    });
    this.state.calls[index] = updated;
    this.commit();
    return updated;
  }

  private commit(): void {
    this.state.version += 1;
    const path = statePath();
    const temporaryPath = `${path}.tmp`;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(temporaryPath, JSON.stringify(this.state, null, 2), "utf8");
    renameSync(temporaryPath, path);
    const snapshot = this.snapshot();
    this.listeners.forEach((listener) => listener(snapshot));
  }
}

const globalStore = globalThis as typeof globalThis & {
  voiceStudioOperationsStore?: OperationsStore;
};

export const operationsStore =
  globalStore.voiceStudioOperationsStore ?? new OperationsStore();

globalStore.voiceStudioOperationsStore = operationsStore;
