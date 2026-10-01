import type {
  AgentTemplate,
  OutboundIntent,
  PipelineStage,
} from "@/domain/voice-studio";

export const intentLabels: Record<OutboundIntent, string> = {
  new_inbound_lead: "New inbound lead response",
  missed_call_recovery: "Missed-call recovery",
  appointment_confirmation: "Appointment confirmation",
  old_lead_reactivation: "Old-lead reactivation",
  renewal_reminder: "Renewal reminder",
  customer_follow_up: "Customer follow-up",
  consented_promotion: "Consented promotion",
  cold_outreach: "True cold outreach",
};

export const stageLabels: Record<PipelineStage, string> = {
  new: "New",
  attempting: "Attempting",
  connected: "Connected",
  qualified: "Qualified",
  appointment: "Appointment",
  won: "Won",
  lost: "Lost",
};

export const agentTemplates: readonly AgentTemplate[] = [
  {
    id: "receptionist",
    name: "Receptionist",
    description: "Answers, routes, schedules, and captures every caller.",
    defaultDirection: "inbound",
    suggestedIntent: null,
  },
  {
    id: "lead_qualifier",
    name: "Lead qualifier",
    description: "Responds quickly, qualifies fit, and books the next step.",
    defaultDirection: "both",
    suggestedIntent: "new_inbound_lead",
  },
  {
    id: "appointment_coordinator",
    name: "Appointment coordinator",
    description: "Confirms bookings, handles changes, and reduces no-shows.",
    defaultDirection: "outbound",
    suggestedIntent: "appointment_confirmation",
  },
  {
    id: "renewal_specialist",
    name: "Renewal specialist",
    description: "Runs timely reminders and hands complex cases to a person.",
    defaultDirection: "outbound",
    suggestedIntent: "renewal_reminder",
  },
  {
    id: "custom",
    name: "Custom agent",
    description: "Start from a purpose, policy, tools, and your own call flow.",
    defaultDirection: "both",
    suggestedIntent: null,
  },
] as const;
