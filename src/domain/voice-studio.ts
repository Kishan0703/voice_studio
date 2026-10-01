import { z } from "zod";

export const outboundIntentSchema = z.enum([
  "new_inbound_lead",
  "missed_call_recovery",
  "appointment_confirmation",
  "old_lead_reactivation",
  "renewal_reminder",
  "customer_follow_up",
  "consented_promotion",
  "cold_outreach",
]);

export const pipelineStageIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9:_-]*$/);
export const pipelineStageSchema = pipelineStageIdSchema;

export const agentStatusSchema = z.enum(["live", "paused", "draft"]);
export const callDirectionSchema = z.enum(["inbound", "outbound"]);
export const callOutcomeSchema = z.enum([
  "appointment",
  "qualified",
  "follow_up",
  "not_interested",
  "missed",
  "completed",
  "failed",
  "busy",
  "no_answer",
  "in_progress",
]);

export type OutboundIntent = z.infer<typeof outboundIntentSchema>;
export type PipelineStage = z.infer<typeof pipelineStageIdSchema>;
export type AgentStatus = z.infer<typeof agentStatusSchema>;
export type CallDirection = z.infer<typeof callDirectionSchema>;
export type CallOutcome = z.infer<typeof callOutcomeSchema>;

export type AgentTemplateId =
  | "receptionist"
  | "lead_qualifier"
  | "appointment_coordinator"
  | "renewal_specialist"
  | "custom";

export interface AgentTemplate {
  readonly id: AgentTemplateId;
  readonly name: string;
  readonly description: string;
  readonly defaultDirection: CallDirection | "both";
  readonly suggestedIntent: OutboundIntent | null;
}

export const pipelineStageDefinitionSchema = z.object({
  id: pipelineStageIdSchema,
  name: z.string().trim().min(1).max(40),
  color: z.enum(["blue", "amber", "violet", "green", "red", "slate"]),
  category: z.enum(["open", "won", "lost"]),
  visible: z.boolean(),
});

export const pipelineDefinitionSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1).max(60),
  defaultStageId: pipelineStageIdSchema,
  stages: z.array(pipelineStageDefinitionSchema).min(2).max(20),
  revision: z.number().int().nonnegative(),
});

export const updatePipelineInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  defaultStageId: pipelineStageIdSchema,
  expectedRevision: z.number().int().nonnegative(),
  stages: z.array(pipelineStageDefinitionSchema).min(2).max(20),
}).superRefine((value, context) => {
  const ids = value.stages.map((stage) => stage.id);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({
      code: "custom",
      message: "Stage IDs must be unique.",
      path: ["stages"],
    });
  }
  if (!ids.includes(value.defaultStageId)) {
    context.addIssue({
      code: "custom",
      message: "The entry stage must exist in the pipeline.",
      path: ["defaultStageId"],
    });
  }
  if (!value.stages.some((stage) => stage.visible)) {
    context.addIssue({
      code: "custom",
      message: "At least one stage must be visible.",
      path: ["stages"],
    });
  }
});

export type UpdatePipelineInput = z.infer<typeof updatePipelineInputSchema>;

export type PipelineStageDefinition = z.infer<
  typeof pipelineStageDefinitionSchema
>;
export type PipelineDefinition = z.infer<typeof pipelineDefinitionSchema>;

export const defaultPipeline: PipelineDefinition = {
  id: "default",
  name: "Conversation pipeline",
  defaultStageId: "new",
  revision: 1,
  stages: [
    { id: "new", name: "New", color: "blue", category: "open", visible: true },
    {
      id: "attempting",
      name: "Contacting",
      color: "amber",
      category: "open",
      visible: true,
    },
    {
      id: "connected",
      name: "Connected",
      color: "violet",
      category: "open",
      visible: false,
    },
    {
      id: "qualified",
      name: "Qualified",
      color: "violet",
      category: "open",
      visible: true,
    },
    {
      id: "appointment",
      name: "Booked",
      color: "green",
      category: "open",
      visible: true,
    },
    { id: "won", name: "Won", color: "green", category: "won", visible: true },
    { id: "lost", name: "Lost", color: "red", category: "lost", visible: false },
  ],
};

export const workflowBlockIdSchema = z.enum([
  "disclose_and_greet",
  "identify_intent",
  "collect_contact",
  "resolve_or_qualify",
  "confirm_next_step",
  "crm_disposition",
  "close_or_handoff",
]);

export const workflowBlockSchema = z.object({
  id: workflowBlockIdSchema,
  enabled: z.boolean(),
  instruction: z.string().trim().max(240),
});

export const agentPolicySchema = z.object({
  discloseAi: z.boolean(),
  supportedLanguages: z.array(z.enum(["en", "hi", "gu", "ta", "te", "kn", "ml", "mr"])).min(1),
  allowedTopics: z.array(z.string().trim().min(2).max(120)).max(20),
  forbiddenTopics: z.array(z.string().trim().min(2).max(120)).max(20),
  prohibitedData: z.array(
    z.enum(["otp", "password", "payment_card", "government_id", "bank_account"]),
  ),
  collectableFields: z.array(
    z.enum([
      "name",
      "phone",
      "email",
      "company",
      "reason",
      "callback_time",
      "appointment_preference",
    ]),
  ),
  outOfScopeBehavior: z.enum(["clarify", "take_message", "handoff", "decline"]),
  maxCallMinutes: z.number().int().min(1).max(60),
  maxTurns: z.number().int().min(2).max(100),
  maxReplyCharacters: z.number().int().min(80).max(600),
  handoffNumber: z.string().trim().nullable(),
  failureBehavior: z.enum(["take_message", "schedule_callback", "end_call"]),
  allowedOutboundIntents: z
    .array(outboundIntentSchema)
    .min(1)
    .default([
      "new_inbound_lead",
      "missed_call_recovery",
      "appointment_confirmation",
      "old_lead_reactivation",
      "renewal_reminder",
      "customer_follow_up",
      "consented_promotion",
      "cold_outreach",
    ]),
  callingTimezone: z.string().trim().min(1).default("Asia/Kolkata"),
  callingWindowStartHour: z.number().int().min(0).max(23).default(9),
  callingWindowEndHour: z.number().int().min(1).max(24).default(18),
  maxOutboundAttempts: z.number().int().min(1).max(20).default(3),
});

export type AgentPolicy = z.infer<typeof agentPolicySchema>;
export type WorkflowBlock = z.infer<typeof workflowBlockSchema>;

export const defaultAgentPolicy: AgentPolicy = {
  discloseAi: true,
  supportedLanguages: ["en", "hi"],
  allowedTopics: ["The assigned business purpose", "Contact capture and callback requests"],
  forbiddenTopics: [
    "Medical, legal, or financial advice",
    "Promises about price, availability, refunds, or outcomes without a connected tool",
  ],
  prohibitedData: ["otp", "password", "payment_card", "government_id", "bank_account"],
  collectableFields: ["name", "phone", "reason", "callback_time"],
  outOfScopeBehavior: "take_message",
  maxCallMinutes: 10,
  maxTurns: 30,
  maxReplyCharacters: 260,
  handoffNumber: null,
  failureBehavior: "take_message",
  allowedOutboundIntents: [
    "new_inbound_lead",
    "missed_call_recovery",
    "appointment_confirmation",
    "old_lead_reactivation",
    "renewal_reminder",
    "customer_follow_up",
    "consented_promotion",
    "cold_outreach",
  ],
  callingTimezone: "Asia/Kolkata",
  callingWindowStartHour: 9,
  callingWindowEndHour: 18,
  maxOutboundAttempts: 3,
};

export const defaultWorkflow: readonly WorkflowBlock[] = [
  {
    id: "disclose_and_greet",
    enabled: true,
    instruction: "Identify the organization and disclose that this is an AI assistant.",
  },
  {
    id: "identify_intent",
    enabled: true,
    instruction: "Ask one concise question to understand the caller's goal.",
  },
  {
    id: "collect_contact",
    enabled: true,
    instruction: "Collect only approved contact fields that are needed for the next step.",
  },
  {
    id: "resolve_or_qualify",
    enabled: true,
    instruction: "Resolve only within the allowed scope; otherwise use the configured fallback.",
  },
  {
    id: "confirm_next_step",
    enabled: true,
    instruction: "Repeat the agreed next step without claiming an unverified action is complete.",
  },
  {
    id: "crm_disposition",
    enabled: true,
    instruction: "Propose a structured outcome; never move the CRM pipeline directly.",
  },
  {
    id: "close_or_handoff",
    enabled: true,
    instruction: "Close politely or hand off using the configured boundary rule.",
  },
];

export const crmDispositionSchema = z.enum([
  "appointment",
  "qualified",
  "follow_up",
  "not_interested",
  "missed",
  "completed",
  "failed",
  "busy",
  "no_answer",
]);

export const crmStageMappingSchema = z.object({
  disposition: crmDispositionSchema,
  stageId: pipelineStageIdSchema,
  mode: z.enum(["automatic", "review"]),
});

export const defaultCrmMappings: readonly z.infer<
  typeof crmStageMappingSchema
>[] = [
  { disposition: "appointment", stageId: "appointment", mode: "review" },
  { disposition: "qualified", stageId: "qualified", mode: "automatic" },
  { disposition: "follow_up", stageId: "attempting", mode: "automatic" },
  { disposition: "not_interested", stageId: "lost", mode: "review" },
  { disposition: "completed", stageId: "attempting", mode: "automatic" },
  { disposition: "missed", stageId: "attempting", mode: "automatic" },
  { disposition: "busy", stageId: "attempting", mode: "automatic" },
  { disposition: "no_answer", stageId: "attempting", mode: "automatic" },
  { disposition: "failed", stageId: "attempting", mode: "automatic" },
];

export interface VoiceAgent {
  readonly id: string;
  readonly name: string;
  readonly templateId: AgentTemplateId;
  readonly purpose: string;
  readonly status: AgentStatus;
  readonly direction: CallDirection | "both";
  readonly runtimeId: string;
  readonly phoneNumber: string | null;
  readonly callsToday: number;
  readonly successRate: number;
  readonly pipelineId: string;
  readonly policy: AgentPolicy;
  readonly workflow: WorkflowBlock[];
  readonly crm: {
    readonly createLeadOnInbound: boolean;
    readonly entryStageId: string;
    readonly mappings: z.infer<typeof crmStageMappingSchema>[];
  };
}

export const leadStageEventSchema = z.object({
  id: z.string(),
  fromStageId: pipelineStageIdSchema.nullable(),
  toStageId: pipelineStageIdSchema,
  source: z.enum(["manual", "call_rule", "agent_proposal", "migration"]),
  reason: z.string(),
  callId: z.string().nullable(),
  createdAt: z.string(),
});

export interface Lead {
  readonly id: string;
  readonly name: string;
  readonly company: string;
  readonly phone: string;
  readonly stage: PipelineStage;
  readonly pipelineId: string;
  readonly agentId: string;
  readonly intent: OutboundIntent;
  readonly lastActivity: string;
  readonly attempts: number;
  readonly note: string;
  readonly revision: number;
  readonly history: z.infer<typeof leadStageEventSchema>[];
  readonly suppressed: boolean;
}

export interface CallRecord {
  readonly id: string;
  readonly providerCallId: string;
  readonly contactName: string | null;
  readonly company: string | null;
  readonly contactPhone: string;
  readonly agentId: string | null;
  readonly direction: CallDirection;
  readonly outcome: CallOutcome;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly durationSeconds: number;
  readonly sentiment: "positive" | "neutral" | "negative" | null;
  readonly intent: OutboundIntent | null;
  readonly leadId: string | null;
  readonly businessDisposition: z.infer<typeof crmDispositionSchema> | null;
  readonly dispositionConfidence: number | null;
}

export const createAgentInputSchema = z.object({
  name: z.string().trim().min(2).max(60),
  templateId: z.enum([
    "receptionist",
    "lead_qualifier",
    "appointment_coordinator",
    "renewal_specialist",
    "custom",
  ]),
  purpose: z.string().trim().min(12).max(360),
  direction: z.enum(["inbound", "outbound", "both"]),
});

export type CreateAgentInput = z.infer<typeof createAgentInputSchema>;

export const updateAgentInputSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  purpose: z.string().trim().min(12).max(360).optional(),
  status: agentStatusSchema.optional(),
  direction: z.enum(["inbound", "outbound", "both"]).optional(),
  pipelineId: z.string().trim().min(1).optional(),
  policy: agentPolicySchema.optional(),
  workflow: z.array(workflowBlockSchema).min(1).max(12).optional(),
  crm: z
    .object({
      createLeadOnInbound: z.boolean(),
      entryStageId: pipelineStageIdSchema,
      mappings: z.array(crmStageMappingSchema).max(20),
    })
    .optional(),
});

export type UpdateAgentInput = z.infer<typeof updateAgentInputSchema>;

export const voiceAgentSchema = z.object({
  id: z.string(),
  name: z.string(),
  templateId: z.enum([
    "receptionist",
    "lead_qualifier",
    "appointment_coordinator",
    "renewal_specialist",
    "custom",
  ]),
  purpose: z.string(),
  status: agentStatusSchema,
  direction: z.enum(["inbound", "outbound", "both"]),
  runtimeId: z.string(),
  phoneNumber: z.string().nullable(),
  callsToday: z.number().int().nonnegative(),
  successRate: z.number().min(0).max(1),
  pipelineId: z.string().default("default"),
  policy: agentPolicySchema.default(defaultAgentPolicy),
  workflow: z.array(workflowBlockSchema).default([...defaultWorkflow]),
  crm: z
    .object({
      createLeadOnInbound: z.boolean(),
      entryStageId: pipelineStageIdSchema,
      mappings: z.array(crmStageMappingSchema),
    })
    .default({
      createLeadOnInbound: true,
      entryStageId: "new",
      mappings: [...defaultCrmMappings],
    }),
});

export const leadSchema = z.object({
  id: z.string(),
  name: z.string(),
  company: z.string(),
  phone: z.string(),
  stage: pipelineStageSchema,
  pipelineId: z.string().default("default"),
  agentId: z.string(),
  intent: outboundIntentSchema,
  lastActivity: z.string(),
  attempts: z.number().int().nonnegative(),
  note: z.string(),
  revision: z.number().int().nonnegative().default(0),
  history: z.array(leadStageEventSchema).default([]),
  suppressed: z.boolean().default(false),
});

export const callRecordSchema = z.object({
  id: z.string(),
  providerCallId: z.string(),
  contactName: z.string().nullable(),
  company: z.string().nullable(),
  contactPhone: z.string(),
  agentId: z.string().nullable(),
  direction: callDirectionSchema,
  outcome: callOutcomeSchema,
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  durationSeconds: z.number().int().nonnegative(),
  sentiment: z.enum(["positive", "neutral", "negative"]).nullable(),
  intent: outboundIntentSchema.nullable(),
  leadId: z.string().nullable().default(null),
  businessDisposition: crmDispositionSchema.nullable().default(null),
  dispositionConfidence: z.number().min(0).max(1).nullable().default(null),
});

export const operationsSnapshotSchema = z.object({
  version: z.number().int().nonnegative(),
  generatedAt: z.string(),
  provider: z.object({
    vobizConfigured: z.boolean(),
    mediaStreamConfigured: z.boolean(),
    liveDialingEnabled: z.boolean(),
  }),
  metrics: z.object({
    activeAgents: z.number().int().nonnegative(),
    callsToday: z.number().int().nonnegative(),
    connectedCalls: z.number().int().nonnegative(),
    connectionRate: z.number().min(0).max(1),
    appointments: z.number().int().nonnegative(),
    activeCalls: z.number().int().nonnegative(),
  }),
  hourlyVolume: z.array(
    z.object({
      label: z.string(),
      value: z.number().int().nonnegative(),
    }),
  ),
  pipelines: z.array(pipelineDefinitionSchema),
  agents: z.array(voiceAgentSchema),
  leads: z.array(leadSchema),
  calls: z.array(callRecordSchema),
});

export type OperationsSnapshot = z.infer<typeof operationsSnapshotSchema>;

export const vobizPhoneNumberSchema = z.object({
  id: z.string(),
  e164: z.string(),
  country: z.string(),
  region: z.string().nullable().optional(),
  capabilities: z.object({
    voice: z.boolean(),
    sms: z.boolean(),
    mms: z.boolean(),
    fax: z.boolean(),
  }),
  status: z.string(),
  voice_enabled: z.boolean().optional(),
  application_id: z.string().nullable().optional(),
  routing: z.enum(["direct_application", "default_application", "unassigned"]).optional(),
  is_blocked: z.boolean().optional(),
  is_trial_number: z.boolean().optional(),
});

export const vobizPhoneNumbersResponseSchema = z.object({
  items: z.array(vobizPhoneNumberSchema),
  total: z.number().int().nonnegative(),
});

export type VobizPhoneNumber = z.infer<typeof vobizPhoneNumberSchema>;

export const vobizCallRequestSchema = z.object({
  to: z.string().regex(/^\+[1-9]\d{7,14}$/, "Use an E.164 phone number"),
  from: z.string().regex(/^\+[1-9]\d{7,14}$/, "Use an E.164 phone number"),
  agentId: z.string().trim().min(1),
  intent: outboundIntentSchema,
  consentReference: z.string().trim().min(3),
});

export type VobizCallRequest = z.infer<typeof vobizCallRequestSchema>;

export const agentTestTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(2_000),
});

export const agentTestResponseSchema = z.object({
  transcript: z.string().min(1),
  reply: z.string().min(1),
  detectedLanguage: z.string().nullable(),
  audioBase64: z.string().min(1),
  audioMimeType: z.string().min(1),
  model: z.string().min(1),
  latency: z.object({
    sttMs: z.number().int().nonnegative(),
    llmMs: z.number().int().nonnegative(),
    ttsMs: z.number().int().nonnegative(),
    totalMs: z.number().int().nonnegative(),
    audioTurnMs: z.number().int().nonnegative().optional(),
  }),
});

export type AgentTestTurn = z.infer<typeof agentTestTurnSchema>;
export type AgentTestResponse = z.infer<typeof agentTestResponseSchema>;

export const agentTestCallRequestSchema = z.object({
  agentId: z.string().trim().min(1),
  to: z.string().regex(/^\+[1-9]\d{7,14}$/, "Use an E.164 phone number"),
  consent: z.literal(true),
});

export const agentTestCallReadinessSchema = z.object({
  ready: z.boolean(),
  sourceNumber: z.string().nullable(),
  checks: z.object({
    credentials: z.boolean(),
    sourceNumber: z.boolean(),
    sourceNumberVerified: z.boolean(),
    publicCallbacks: z.boolean(),
    mediaStream: z.boolean(),
    xmlApplication: z.boolean(),
    deepgramFlux: z.boolean(),
    groqSpeech: z.boolean(),
    groqReply: z.boolean(),
    rumikVoice: z.boolean(),
    liveDialingEnabled: z.boolean(),
  }),
});

export type AgentTestCallRequest = z.infer<
  typeof agentTestCallRequestSchema
>;
export type AgentTestCallReadiness = z.infer<
  typeof agentTestCallReadinessSchema
>;

export const callDiagnosticEventTypeSchema = z.enum([
  "stream_connected",
  "greeting_queued",
  "speech_started",
  "utterance_endpoint",
  "transcribing",
  "transcript",
  "agent_reply",
  "reply_dropped",
  "provider_error",
  "stream_closed",
]);

export const callDiagnosticEventSchema = z.object({
  id: z.string(),
  callId: z.string(),
  type: callDiagnosticEventTypeSchema,
  at: z.string(),
  message: z.string(),
  details: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional(),
});

export const createCallDiagnosticEventSchema = callDiagnosticEventSchema.omit({
  id: true,
  at: true,
});

export const callDiagnosticsResponseSchema = z.object({
  items: z.array(callDiagnosticEventSchema),
});

export type CallDiagnosticEvent = z.infer<typeof callDiagnosticEventSchema>;
export type CreateCallDiagnosticEvent = z.infer<
  typeof createCallDiagnosticEventSchema
>;
