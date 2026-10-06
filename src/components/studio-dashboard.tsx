"use client";

import {
  Badge,
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
} from "@fluentui/react-components";
import {
  Add24Regular,
  ArrowRight20Regular,
  Board24Filled,
  Board24Regular,
  Bot24Filled,
  Bot24Regular,
  Call24Filled,
  Call24Regular,
  CheckmarkCircle24Filled,
  CheckmarkCircle20Regular,
  DataTrending24Filled,
  Dismiss24Regular,
  Home24Regular,
  Mic24Filled,
  PeopleTeam20Regular,
  Phone24Filled,
  Phone24Regular,
  PlugConnected24Regular,
  Pulse24Filled,
  Pulse24Regular,
  Search20Regular,
  Settings24Filled,
  Settings24Regular,
  Speaker224Filled,
} from "@fluentui/react-icons";
import { useEffect, useMemo, useState } from "react";
import { AgentTestDialog } from "@/components/agent-test-dialog";
import {
  AgentSettingsDialog,
  PipelineManagerDialog,
} from "@/components/configuration-dialogs";
import {
  useRealtimeOperations,
  type RealtimeStatus,
} from "@/components/use-realtime-operations";
import {
  agentTemplates,
  intentLabels,
} from "@/data/catalog";
import {
  createAgentInputSchema,
  vobizPhoneNumberSchema,
  voiceAgentSchema,
  type CallRecord,
  type CreateAgentInput,
  type Lead,
  type OperationsSnapshot,
  type OutboundIntent,
  type PipelineDefinition,
  type VoiceAgent,
  type VobizPhoneNumber,
} from "@/domain/voice-studio";
import { VoiceMark } from "@/components/voice-mark";
import baseStyles from "./studio-dashboard.module.css";
import redesignStyles from "./studio-dashboard-v2.module.css";

const styles = { ...baseStyles, ...redesignStyles };

type ViewId =
  | "overview"
  | "agents"
  | "pipeline"
  | "calls"
  | "providers"
  | "numbers";

const navItems = [
  { id: "overview", label: "Overview", icon: <Home24Regular /> },
  { id: "agents", label: "Agents", icon: <Bot24Regular /> },
  { id: "pipeline", label: "Pipeline", icon: <Board24Regular /> },
  { id: "calls", label: "Calls", icon: <Call24Regular /> },
  {
    id: "providers",
    label: "Connections",
    icon: <PlugConnected24Regular />,
  },
  { id: "numbers", label: "Numbers", icon: <Phone24Regular /> },
] as const satisfies readonly {
  readonly id: ViewId;
  readonly label: string;
  readonly icon: React.ReactNode;
}[];

const pageCopy: Record<
  ViewId,
  { readonly title: string; readonly subtitle: string }
> = {
  overview: {
    title: "Voice operations",
    subtitle: "Live coverage, conversations, outcomes, and call capacity.",
  },
  agents: {
    title: "Agent coverage",
    subtitle: "Configure each job, number, policy, and handoff path.",
  },
  pipeline: {
    title: "Conversation pipeline",
    subtitle: "Move every real lead from first attempt to a clear outcome.",
  },
  calls: {
    title: "Call activity",
    subtitle: "Vobiz call events appear here as they happen.",
  },
  providers: {
    title: "Provider connections",
    subtitle: "Bring your own Vobiz, Deepgram, and Rumik credentials.",
  },
  numbers: {
    title: "Phone numbers",
    subtitle: "Use the numbers already available in your connected Vobiz account.",
  },
};

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${remainder.toString().padStart(2, "0")}`;
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "short",
  }).format(date);
}

function findAgent(
  agents: readonly VoiceAgent[],
  id: string | null,
): VoiceAgent | undefined {
  return id ? agents.find((agent) => agent.id === id) : undefined;
}

function realtimeLabel(status: RealtimeStatus): string {
  if (status === "live") return "Live";
  if (status === "connecting") return "Connecting";
  if (status === "reconnecting") return "Reconnecting";
  return "Unavailable";
}

function itemLabel(view: ViewId): string {
  return navItems.find((item) => item.id === view)?.label ?? "Workspace";
}

export function StudioDashboard({
  user,
}: {
  readonly user: {
    readonly name: string;
    readonly email: string;
    readonly role: "owner" | "member";
  };
}) {
  const { snapshot, status } = useRealtimeOperations();
  const [view, setView] = useState<ViewId>("overview");
  const [createOpen, setCreateOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [pipelineManagerOpen, setPipelineManagerOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<VoiceAgent | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);

  const normalizedSearch = search.trim().toLowerCase();
  const filteredLeads = useMemo(
    () =>
      normalizedSearch.length === 0
        ? snapshot.leads
        : snapshot.leads.filter(
            (lead) =>
              lead.name.toLowerCase().includes(normalizedSearch) ||
              lead.company.toLowerCase().includes(normalizedSearch) ||
              lead.phone.toLowerCase().includes(normalizedSearch),
          ),
    [snapshot.leads, normalizedSearch],
  );

  function selectView(nextView: ViewId) {
    setView(nextView);
    setNotice(null);
  }

  async function createAgent(input: CreateAgentInput): Promise<void> {
    const response = await fetch("/api/v1/agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const payload: unknown = await response.json();
    if (!response.ok) {
      throw new Error("The agent could not be saved.");
    }
    const agent = voiceAgentSchema.parse(
      (payload as { readonly data?: unknown }).data,
    );
    setCreateOpen(false);
    setView("agents");
    setNotice(`${agent.name} was saved as a draft agent.`);
  }

  async function moveLead(leadId: string, stage: string): Promise<void> {
    const lead = snapshot.leads.find((item) => item.id === leadId);
    if (!lead) return;
    if (stage === lead.stage) return;

    const response = await fetch(`/api/v1/leads/${leadId}/stage`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stage,
        expectedRevision: lead.revision,
        reason: "Moved manually in the Voice Studio pipeline",
      }),
    });
    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => null);
      setNotice(
        (payload as { readonly error?: string } | null)?.error ===
          "stale_lead_revision"
          ? "This card changed elsewhere. The board is refreshing."
          : "The pipeline change could not be saved.",
      );
    }
  }

  const copy = pageCopy[view];
  const providerReady =
    snapshot.provider.vobizConfigured &&
    snapshot.provider.mediaStreamConfigured;
  const initials = user.name
    .split(/\s+/)
    .map((part) => part.slice(0, 1))
    .join("")
    .slice(0, 2)
    .toUpperCase();

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }

  return (
    <div className={styles["app"]}>
      <a className={styles["skipLink"]} href="#workspace-content">
        Skip to workspace
      </a>
      <header className={styles["topbar"]}>
        <div className={styles["brand"]}>
          <VoiceMark compact />
          <strong>Voice Studio</strong>
          <span className={styles["breadcrumbDivider"]}>/</span>
          <span className={styles["workspaceName"]}>{user.name}</span>
        </div>

        <div
          className={styles["systemStatus"]}
          data-state={providerReady ? "ready" : "attention"}
          title="Provider readiness"
        >
          <span
            className={
              providerReady
                ? styles["statusSignal"]
                : styles["statusSignalPending"]
            }
          />
          <strong>{providerReady ? "Voice stack ready" : "Setup required"}</strong>
        </div>
        <label className={styles["search"]}>
          <span className={styles["visuallyHidden"]}>
            Search contacts, companies, and phone numbers
          </span>
          <Search20Regular />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search contacts, companies, or numbers"
          />
          <kbd>⌘ K</kbd>
        </label>
        <div className={styles["topbarActions"]}>
          <div className={styles["account"]}>
            <button
              className={styles["avatar"]}
              type="button"
              aria-label="Open account menu"
              aria-expanded={accountOpen}
              onClick={() => setAccountOpen((current) => !current)}
            >
              {initials || "VS"}
            </button>
            {accountOpen ? (
              <div className={styles["accountMenu"]}>
                <div>
                  <strong>{user.name}</strong>
                  <span>{user.email}</span>
                </div>
                <small>{user.role} account</small>
                <button type="button" onClick={() => void signOut()}>
                  Sign out
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <nav className={styles["nav"]} aria-label="Main navigation">
        {navItems.map((item) => (
          <button
            key={item.id}
            className={view === item.id ? styles["navActive"] : ""}
            type="button"
            aria-current={view === item.id ? "page" : undefined}
            onClick={() => selectView(item.id)}
          >
            <span className={styles["navIcon"]}>{item.icon}</span>
            {item.label}
          </button>
        ))}
      </nav>

      <main id="workspace-content" className={styles["main"]}>
        <section className={styles["workspaceFrame"]}>
          <div className={styles["content"]}>
            <section className={styles["pageHeader"]}>
              <div>
                <span className={styles["pageEyebrow"]}>
                  Workspace / {itemLabel(view)}
                </span>
                <div className={styles["titleRow"]}>
                  <h1>{copy.title}</h1>
                  <span className={styles["realtimeState"]} data-state={status}>
                    <Pulse24Regular />
                    {realtimeLabel(status)}
                  </span>
                </div>
                <p>{copy.subtitle}</p>
              </div>
              {view === "pipeline" ? (
                <Button
                  appearance="secondary"
                  icon={<Settings24Regular />}
                  onClick={() => setPipelineManagerOpen(true)}
                >
                  Manage stages
                </Button>
              ) : view === "agents" || view === "overview" ? (
                <Button
                  className={styles["blackButton"]}
                  appearance="primary"
                  icon={<Add24Regular />}
                  onClick={() => setCreateOpen(true)}
                >
                  Create agent
                </Button>
              ) : null}
            </section>

            {notice ? (
              <div className={styles["notice"]} role="status">
                <CheckmarkCircle20Regular />
                <span>{notice}</span>
                <Button
                  appearance="subtle"
                  size="small"
                  icon={<Dismiss24Regular />}
                  aria-label="Dismiss message"
                  onClick={() => setNotice(null)}
                />
              </div>
            ) : null}

            {view === "overview" ? (
              <Overview snapshot={snapshot} onNavigate={selectView} />
            ) : null}
            {view === "agents" ? (
              <AgentsView
                agents={snapshot.agents}
                onConfigure={setEditingAgent}
              />
            ) : null}
            {view === "pipeline" ? (
              <PipelineView
                agents={snapshot.agents}
                leads={filteredLeads}
                pipeline={snapshot.pipelines[0] ?? null}
                hasAnyLeads={snapshot.leads.length > 0}
                onMoveLead={(id, stage) => void moveLead(id, stage)}
                hasSearch={normalizedSearch.length > 0}
              />
            ) : null}
            {view === "calls" ? (
              <CallsView calls={snapshot.calls} agents={snapshot.agents} />
            ) : null}
            {view === "providers" ? (
              <ProviderConnections canManage={user.role === "owner"} />
            ) : null}
            {view === "numbers" ? (
              <NumbersView
                provider={snapshot.provider}
                onOpenConnections={() => selectView("providers")}
              />
            ) : null}
          </div>
        </section>
        <footer className={styles["footer"]}>
          <span>Voice Studio © 2026 · Built for real conversations</span>
          <div>
            <span>Status</span>
            <span>Docs</span>
            <span>Privacy</span>
            <span>Version {snapshot.version}</span>
          </div>
        </footer>
      </main>

      <CreateAgentDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreate={createAgent}
      />
      {pipelineManagerOpen ? (
        <PipelineManagerDialog
          open
          pipeline={snapshot.pipelines[0] ?? null}
          leadCounts={snapshot.leads.reduce<Record<string, number>>(
            (counts, lead) => {
              counts[lead.stage] = (counts[lead.stage] ?? 0) + 1;
              return counts;
            },
            {},
          )}
          onOpenChange={setPipelineManagerOpen}
          onSaved={setNotice}
        />
      ) : null}
      {editingAgent ? (
        <AgentSettingsDialog
          open
          agent={
            snapshot.agents.find((agent) => agent.id === editingAgent.id) ??
            editingAgent
          }
          pipeline={snapshot.pipelines[0] ?? null}
          onOpenChange={(open) => {
            if (!open) setEditingAgent(null);
          }}
          onSaved={setNotice}
        />
      ) : null}
    </div>
  );
}

function Overview({
  snapshot,
  onNavigate,
}: {
  readonly snapshot: OperationsSnapshot;
  readonly onNavigate: (view: ViewId) => void;
}) {
  const liveCalls = snapshot.calls.filter(
    (call) => call.outcome === "in_progress",
  );
  const intentCounts = snapshot.calls.reduce(
    (counts, call) => {
      if (call.intent) counts[call.intent] += 1;
      return counts;
    },
    {
      new_inbound_lead: 0,
      missed_call_recovery: 0,
      appointment_confirmation: 0,
      old_lead_reactivation: 0,
      renewal_reminder: 0,
      customer_follow_up: 0,
      consented_promotion: 0,
      cold_outreach: 0,
    } satisfies Record<OutboundIntent, number>,
  );
  const activeIntents = Object.entries(intentCounts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]) as [OutboundIntent, number][];

  return (
    <div className={styles["overviewGrid"]}>
      <section className={styles["metrics"]} aria-label="Today at a glance">
        <article>
          <div className={styles["metricTop"]}>
            <span className={styles["metricIcon"]}>
              <Bot24Filled />
            </span>
            <span>Active agents</span>
          </div>
          <strong>{snapshot.metrics.activeAgents}</strong>
          <small>Live agent status</small>
        </article>
        <article>
          <div className={styles["metricTop"]}>
            <span className={styles["metricIcon"]}>
              <Call24Filled />
            </span>
            <span>Calls today</span>
          </div>
          <strong>{snapshot.metrics.callsToday}</strong>
          <small>From provider events</small>
        </article>
        <article>
          <div className={styles["metricTop"]}>
            <span className={styles["metricIcon"]}>
              <DataTrending24Filled />
            </span>
            <span>Connection rate</span>
          </div>
          <strong>
            {snapshot.metrics.callsToday - snapshot.metrics.activeCalls === 0
              ? "—"
              : `${(snapshot.metrics.connectionRate * 100).toFixed(1)}%`}
          </strong>
          <small>{snapshot.metrics.connectedCalls} connected calls</small>
        </article>
        <article>
          <div className={styles["metricTop"]}>
            <span className={styles["metricIcon"]}>
              <CheckmarkCircle24Filled />
            </span>
            <span>Appointments</span>
          </div>
          <strong>{snapshot.metrics.appointments}</strong>
          <small>Confirmed call outcomes</small>
        </article>
      </section>

      <section className={`${styles["panel"]} ${styles["volumePanel"]}`}>
        <div className={styles["panelHeader"]}>
          <div>
            <h2>Conversation infrastructure</h2>
            <p>The live path from phone network to CRM outcome</p>
          </div>
          <Badge
            className={styles["statusBadge"]}
            appearance="tint"
            color="success"
          >
            Production
          </Badge>
        </div>
        <div className={styles["systemMap"]}>
          <article>
            <span className={styles["systemIcon"]}>
              <Phone24Filled />
            </span>
            <div>
              <strong>Vobiz edge</strong>
              <small>Indian DID · bidirectional stream</small>
            </div>
            <em>{snapshot.provider.vobizConfigured ? "Connected" : "Setup"}</em>
          </article>
          <i />
          <article>
            <span className={styles["systemIcon"]}>
              <Mic24Filled />
            </span>
            <div>
              <strong>{snapshot.agents[0]?.name ?? "Voice agent"}</strong>
              <small>Deepgram Flux · Groq reasoning</small>
            </div>
            <em>{snapshot.agents[0]?.status ?? "Draft"}</em>
          </article>
          <i />
          <article>
            <span className={styles["systemIcon"]}>
              <Speaker224Filled />
            </span>
            <div>
              <strong>Rumik voice</strong>
              <small>Streaming speech · interruption ready</small>
            </div>
            <em>Ready</em>
          </article>
          <i />
          <article>
            <span className={styles["systemIcon"]}>
              <Board24Filled />
            </span>
            <div>
              <strong>{snapshot.pipelines[0]?.name ?? "Conversation CRM"}</strong>
              <small>Validated disposition · stage history</small>
            </div>
            <em>Synced</em>
          </article>
        </div>
      </section>

      <section className={`${styles["panel"]} ${styles["livePanel"]}`}>
        <div className={styles["panelHeader"]}>
          <div>
            <h2>Live now</h2>
            <p>Conversations currently in progress</p>
          </div>
          <button type="button" onClick={() => onNavigate("calls")}>
            View calls <ArrowRight20Regular />
          </button>
        </div>
        {liveCalls.length > 0 ? (
          liveCalls.slice(0, 2).map((call) => {
            const agent = findAgent(snapshot.agents, call.agentId);
            return (
              <div key={call.id} className={styles["liveCall"]}>
                <div className={styles["liveIcon"]}>
                  <Call24Filled />
                </div>
                <div>
                  <strong>
                    {agent?.name ?? "Unassigned"} · {call.contactPhone}
                  </strong>
                  <span>
                    {call.intent
                      ? intentLabels[call.intent]
                      : `${call.direction} call`}
                  </span>
                </div>
                <div className={styles["wave"]} aria-label="Call audio active">
                  {[11, 21, 15, 27, 19, 12, 24, 16].map((height, index) => (
                    <i key={`${height}-${index}`} style={{ height }} />
                  ))}
                </div>
                <time>{formatTimestamp(call.startedAt)}</time>
              </div>
            );
          })
        ) : (
          <div className={styles["panelEmpty"]}>
            <span className={styles["emptyIconTile"]}>
              <Call24Filled />
            </span>
            <strong>No calls in progress</strong>
            <span>The panel will update when a Vobiz call starts.</span>
          </div>
        )}
        <div className={styles["liveEmpty"]}>
          <span>{snapshot.metrics.activeCalls} active sessions</span>
          <strong>
            {snapshot.provider.mediaStreamConfigured
              ? "Media stream configured"
              : "Media stream needs setup"}
          </strong>
        </div>
      </section>

      <section className={`${styles["panel"]} ${styles["coveragePanel"]}`}>
        <div className={styles["panelHeader"]}>
          <div>
            <h2>Agent coverage</h2>
            <p>Current workload and recorded outcomes</p>
          </div>
          <button type="button" onClick={() => onNavigate("agents")}>
            Manage agents <ArrowRight20Regular />
          </button>
        </div>
        {snapshot.agents.length > 0 ? (
          <div className={styles["coverageList"]}>
            {snapshot.agents.slice(0, 4).map((agent) => (
              <div key={agent.id} className={styles["coverageRow"]}>
                <div className={styles["agentAvatar"]}>
                  <Bot24Filled />
                </div>
                <div className={styles["coverageIdentity"]}>
                  <strong>{agent.name}</strong>
                  <span>{agent.purpose}</span>
                </div>
                <span className={styles["coverageCalls"]}>
                  {agent.callsToday} calls
                </span>
                <span className={styles["rate"]}>
                  {agent.callsToday === 0
                    ? "—"
                    : `${Math.round(agent.successRate * 100)}%`}
                </span>
                <Badge
                  className={styles["statusBadge"]}
                  appearance="tint"
                  color={
                    agent.status === "live"
                      ? "success"
                      : agent.status === "paused"
                        ? "warning"
                        : "informative"
                  }
                >
                  {agent.status}
                </Badge>
              </div>
            ))}
          </div>
        ) : (
          <div className={styles["panelEmpty"]}>
            <span className={styles["emptyIconTile"]}>
              <Bot24Filled />
            </span>
            <strong>No agents configured</strong>
            <span>Create an agent to begin assigning call coverage.</span>
          </div>
        )}
      </section>

      <section className={`${styles["panel"]} ${styles["intentPanel"]}`}>
        <div className={styles["panelHeader"]}>
          <div>
            <h2>Outbound intent mix</h2>
            <p>Intent attached to actual outbound calls</p>
          </div>
        </div>
        {activeIntents.length > 0 ? (
          <div className={styles["intentList"]}>
            {activeIntents.slice(0, 5).map(([intent, count]) => (
              <div key={intent}>
                <span>{intentLabels[intent]}</span>
                <strong>{count}</strong>
              </div>
            ))}
          </div>
        ) : (
          <div className={styles["panelEmpty"]}>
            <span className={styles["emptyIconTile"]}>
              <PeopleTeam20Regular />
            </span>
            <strong>No outbound activity yet</strong>
            <span>Intent counts appear only after a real call is placed.</span>
          </div>
        )}
      </section>
    </div>
  );
}

function AgentsView({
  agents,
  onConfigure,
}: {
  readonly agents: readonly VoiceAgent[];
  readonly onConfigure: (agent: VoiceAgent) => void;
}) {
  const [testAgent, setTestAgent] = useState<VoiceAgent | null>(null);

  if (agents.length === 0) {
    return (
      <section className={styles["emptyState"]}>
        <span className={styles["emptyIconTile"]}>
          <Bot24Filled />
        </span>
        <h2>No agents configured</h2>
        <p>Create your first workflow from the button above.</p>
      </section>
    );
  }

  return (
    <>
      <section className={styles["agentGrid"]} aria-label="Voice agents">
        {agents.map((agent) => {
          return (
            <article
              key={agent.id}
              className={styles["agentCard"]}
              data-status={agent.status}
            >
            <header>
              <div className={styles["agentAvatarLarge"]}>
                <Bot24Filled />
              </div>
              <div>
                <h2>{agent.name}</h2>
                <span>
                  {
                    agentTemplates.find(
                      (item) => item.id === agent.templateId,
                    )?.name
                  }
                </span>
              </div>
              <Badge
                className={styles["statusBadge"]}
                appearance="tint"
                color={
                  agent.status === "live"
                    ? "success"
                    : agent.status === "paused"
                      ? "warning"
                      : "informative"
                }
              >
                {agent.status}
              </Badge>
            </header>
            <p>{agent.purpose}</p>
            <dl>
              <div>
                <dt>Coverage</dt>
                <dd>{agent.direction}</dd>
              </div>
              <div>
                <dt>Voice pipeline</dt>
                <dd>Deepgram → Rumik</dd>
              </div>
              <div>
                <dt>Number</dt>
                <dd>{agent.phoneNumber ?? "Needs a number"}</dd>
              </div>
              <div>
                <dt>Today</dt>
                <dd>{agent.callsToday} calls</dd>
              </div>
            </dl>
            <footer>
              <span>
                {agent.callsToday === 0
                  ? "No completed calls"
                  : `${Math.round(agent.successRate * 100)}% recorded outcome rate`}
              </span>
              <div>
                <Button
                  appearance="subtle"
                  size="small"
                  onClick={() => onConfigure(agent)}
                >
                  Configure
                </Button>
                <Button
                  appearance="subtle"
                  size="small"
                  onClick={() => setTestAgent(agent)}
                >
                  Test agent
                </Button>
              </div>
            </footer>
            </article>
          );
        })}
      </section>
      <AgentTestDialog
        agent={testAgent}
        open={testAgent !== null}
        onOpenChange={(open) => {
          if (!open) setTestAgent(null);
        }}
      />
    </>
  );
}

function PipelineView({
  agents,
  leads,
  pipeline,
  onMoveLead,
  hasSearch,
  hasAnyLeads,
}: {
  readonly agents: readonly VoiceAgent[];
  readonly leads: readonly Lead[];
  readonly pipeline: PipelineDefinition | null;
  readonly onMoveLead: (id: string, stage: string) => void;
  readonly hasSearch: boolean;
  readonly hasAnyLeads: boolean;
}) {
  if (hasSearch && leads.length === 0) {
    return (
      <section className={styles["emptyState"]}>
        <span className={styles["emptyIconTile"]}>
          <Search20Regular />
        </span>
        <h2>No matching conversations</h2>
        <p>Try a different contact, company, or phone number.</p>
      </section>
    );
  }

  return (
    <section className={styles["pipeline"]} aria-label="Conversation pipeline">
      <div className={styles["pipelineToolbar"]}>
        <div>
          <strong>{pipeline?.name ?? "Pipeline"}</strong>
          <span>
            {pipeline?.stages.filter((stage) => stage.visible).length ?? 0} visible
            stages · {leads.length} records
          </span>
        </div>
        <span>Automatic rules are server-controlled</span>
      </div>
      {hasSearch ? (
        <p className={styles["filterNote"]}>
          {leads.length} matching pipeline records
        </p>
      ) : !hasAnyLeads ? (
        <div className={styles["pipelineEmptyNote"]}>
          <span className={styles["pipelineEmptyIcon"]}>
            <Board24Filled />
          </span>
          <div>
            <strong>Ready for the first conversation</strong>
            <span>
              Qualified calls and CRM events will enter the first stage
              automatically.
            </span>
          </div>
        </div>
      ) : null}
      <div className={styles["pipelineScroller"]}>
        {pipeline?.stages
          .filter((stage) => stage.visible)
          .map((stage) => {
          const stageLeads = leads.filter((lead) => lead.stage === stage.id);
          return (
            <section
              key={stage.id}
              className={styles["pipelineColumn"]}
              data-stage-color={stage.color}
            >
              <header>
                <h2>{stage.name}</h2>
                <span>{stageLeads.length}</span>
              </header>
              <div className={styles["pipelineCards"]}>
                {stageLeads.map((lead) => {
                  const agent = findAgent(agents, lead.agentId);
                  return (
                    <article key={lead.id} className={styles["leadCard"]}>
                      <div className={styles["leadTopline"]}>
                        <strong>{lead.name}</strong>
                        <span>{lead.attempts} tries</span>
                      </div>
                      <p>{lead.company}</p>
                      <span className={styles["intentLabel"]}>
                        {intentLabels[lead.intent]}
                      </span>
                      <small>{lead.note}</small>
                      <footer>
                        <span>
                          {agent?.name ?? "Unassigned"} ·{" "}
                          {formatTimestamp(lead.lastActivity)}
                        </span>
                        <label className={styles["stagePicker"]}>
                          <span className={styles["visuallyHidden"]}>
                            Move {lead.name}
                          </span>
                          <select
                            value={lead.stage}
                            onChange={(event) =>
                              onMoveLead(lead.id, event.target.value)
                            }
                          >
                            {pipeline.stages.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </footer>
                    </article>
                  );
                })}
                {stageLeads.length === 0 ? (
                  <div className={styles["columnEmpty"]}>No conversations</div>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}

function CallsView({
  agents,
  calls,
}: {
  readonly agents: readonly VoiceAgent[];
  readonly calls: readonly CallRecord[];
}) {
  if (calls.length === 0) {
    return (
      <section className={styles["emptyState"]}>
        <span className={styles["emptyIconTile"]}>
          <Call24Filled />
        </span>
        <h2>No calls yet</h2>
        <p>Vobiz answer and hangup events will appear here in real time.</p>
      </section>
    );
  }

  const completedCalls = calls.filter(
    (call) => call.outcome !== "in_progress",
  );
  const connectedCalls = completedCalls.filter(
    (call) =>
      !["failed", "busy", "no_answer", "missed"].includes(call.outcome),
  );
  const averageDuration =
    completedCalls.length === 0
      ? 0
      : Math.round(
          completedCalls.reduce(
            (total, call) => total + call.durationSeconds,
            0,
          ) / completedCalls.length,
        );

  return (
    <div className={styles["callsWorkspace"]}>
      <section className={styles["callsSummary"]} aria-label="Call summary">
        <article>
          <span className={styles["metricIcon"]}>
            <Call24Filled />
          </span>
          <div>
            <small>Recorded calls</small>
            <strong>{calls.length}</strong>
          </div>
        </article>
        <article>
          <span className={styles["metricIcon"]}>
            <CheckmarkCircle24Filled />
          </span>
          <div>
            <small>Connected</small>
            <strong>{connectedCalls.length}</strong>
          </div>
        </article>
        <article>
          <span className={styles["metricIcon"]}>
            <Pulse24Filled />
          </span>
          <div>
            <small>Average duration</small>
            <strong>{formatDuration(averageDuration)}</strong>
          </div>
        </article>
      </section>

      <section className={styles["tablePanel"]}>
      <div className={styles["tableToolbar"]}>
        <div>
          <h2>Recent calls</h2>
          <p>Newest provider events first.</p>
        </div>
        <Button appearance="secondary" disabled>
          Export not configured
        </Button>
      </div>
      <div className={styles["tableScroll"]}>
        <table>
          <thead>
            <tr>
              <th>Contact</th>
              <th>Agent</th>
              <th>Direction</th>
              <th>Outcome</th>
              <th>Intent</th>
              <th>Started</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            {calls.map((call) => (
              <tr key={call.id}>
                <td>
                  <strong>{call.contactName ?? call.contactPhone}</strong>
                  <span>
                    {call.company ??
                      `Call ref · ${call.providerCallId.slice(0, 8)}`}
                  </span>
                </td>
                <td>
                  {findAgent(agents, call.agentId)?.name ?? "Unassigned"}
                </td>
                <td>
                  <span
                    className={styles["directionLabel"]}
                    data-direction={call.direction}
                  >
                    <ArrowRight20Regular />
                    {call.direction}
                  </span>
                </td>
                <td>
                  <Badge
                    className={styles["statusBadge"]}
                    appearance="tint"
                    color={
                      call.outcome === "appointment" ||
                      call.outcome === "qualified" ||
                      call.outcome === "completed"
                        ? "success"
                        : call.outcome === "in_progress"
                          ? "informative"
                          : "subtle"
                    }
                  >
                    {call.outcome.replaceAll("_", " ")}
                  </Badge>
                </td>
                <td>{call.intent ? intentLabels[call.intent] : "Not set"}</td>
                <td>
                  <time>{formatTimestamp(call.startedAt)}</time>
                </td>
                <td className={styles["durationCell"]}>
                  {formatDuration(call.durationSeconds)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </section>
    </div>
  );
}

type ProviderId = "vobiz" | "deepgram" | "rumik";

interface ProviderSummaryItem {
  readonly configured: boolean;
  readonly source: "workspace" | "environment" | null;
  readonly secretHint: string | null;
  readonly updatedAt: string | null;
  readonly accountHint?: string | null;
  readonly phoneHint?: string | null;
}

type ProviderSummary = Record<ProviderId, ProviderSummaryItem>;

const providerDetails = {
  vobiz: {
    name: "Vobiz",
    role: "Phone network",
    description:
      "Connect the account that owns your inbound and outbound phone number.",
  },
  deepgram: {
    name: "Deepgram",
    role: "Realtime transcription",
    description:
      "Streams caller audio into low-latency transcripts and turn detection.",
  },
  rumik: {
    name: "Rumik",
    role: "Streaming voice",
    description:
      "Generates the agent voice and sends speech back into the live call.",
  },
} as const satisfies Record<
  ProviderId,
  {
    readonly name: string;
    readonly role: string;
    readonly description: string;
  }
>;

function providerGlyph(provider: ProviderId) {
  if (provider === "vobiz") return <Phone24Filled />;
  if (provider === "deepgram") return <Mic24Filled />;
  return <Speaker224Filled />;
}

async function requestProviderSummary(): Promise<ProviderSummary> {
  const response = await fetch("/api/v1/provider-credentials", {
    cache: "no-store",
  });
  const payload: unknown = await response.json();
  if (!response.ok) throw new Error("Could not load provider connections.");
  return (payload as { readonly data: ProviderSummary }).data;
}

function ProviderConnections({
  canManage,
}: {
  readonly canManage: boolean;
}) {
  const [selected, setSelected] = useState<ProviderId>("vobiz");
  const [summary, setSummary] = useState<ProviderSummary | null>(null);
  const [status, setStatus] = useState<
    "loading" | "idle" | "saving" | "error"
  >("loading");
  const [message, setMessage] = useState<string | null>(null);
  const [authId, setAuthId] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [apiKey, setApiKey] = useState("");

  useEffect(() => {
    let active = true;
    void requestProviderSummary()
      .then((data) => {
        if (active) {
          setSummary(data);
          setStatus("idle");
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        setMessage(
          error instanceof Error
            ? error.message
            : "Could not load provider connections.",
        );
        setStatus("error");
      });
    return () => {
      active = false;
    };
  }, []);

  async function retrySummary() {
    setStatus("loading");
    setMessage(null);
    try {
      setSummary(await requestProviderSummary());
      setStatus("idle");
    } catch (error: unknown) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not load provider connections.",
      );
      setStatus("error");
    }
  }

  function selectProvider(provider: ProviderId) {
    setSelected(provider);
    setMessage(null);
    setAuthId("");
    setAuthToken("");
    setPhoneNumber("");
    setApiKey("");
  }

  async function saveConnection() {
    setStatus("saving");
    setMessage(null);
    try {
      const response = await fetch("/api/v1/provider-credentials", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          selected === "vobiz"
            ? {
                provider: selected,
                credentials: { authId, authToken, phoneNumber },
              }
            : { provider: selected, credentials: { apiKey } },
        ),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error("Check the credential fields and try again.");
      }
      setSummary((payload as { readonly data: ProviderSummary }).data);
      setAuthId("");
      setAuthToken("");
      setPhoneNumber("");
      setApiKey("");
      setMessage(`${providerDetails[selected].name} credentials saved.`);
      setStatus("idle");
    } catch (error: unknown) {
      setMessage(
        error instanceof Error ? error.message : "The connection was not saved.",
      );
      setStatus("error");
    }
  }

  async function removeConnection() {
    setStatus("saving");
    setMessage(null);
    try {
      const response = await fetch(
        `/api/v1/provider-credentials?provider=${selected}`,
        { method: "DELETE" },
      );
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error("The saved connection was not removed.");
      setSummary((payload as { readonly data: ProviderSummary }).data);
      setMessage(`${providerDetails[selected].name} workspace key removed.`);
      setStatus("idle");
    } catch (error: unknown) {
      setMessage(
        error instanceof Error ? error.message : "The connection was not removed.",
      );
      setStatus("error");
    }
  }

  const current = summary?.[selected] ?? null;
  const detail = providerDetails[selected];
  const canSave =
    canManage &&
    status !== "saving" &&
    (selected === "vobiz"
      ? authId.trim() !== "" &&
        authToken.trim() !== "" &&
        phoneNumber.trim() !== ""
      : apiKey.trim() !== "");

  if (!summary && status === "loading") {
    return (
      <section
        className={styles["providerLoading"]}
        aria-label="Loading provider connections"
      >
        <div className={styles["providerLoadingRail"]}>
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className={styles["providerLoadingPanel"]}>
          <i />
          <i />
          <i />
        </div>
      </section>
    );
  }

  if (!summary && status === "error") {
    return (
      <section className={styles["statePanel"]}>
        <span className={styles["statePanelIcon"]}>
          <PlugConnected24Regular />
        </span>
        <div>
          <h2>Connections could not be loaded</h2>
          <p>{message ?? "Check the server connection and try again."}</p>
        </div>
        <Button appearance="secondary" onClick={() => void retrySummary()}>
          Try again
        </Button>
      </section>
    );
  }

  return (
    <div className={styles["providerLayout"]}>
      <aside className={styles["providerRail"]}>
        <header>
          <div>
            <h2>Your providers</h2>
            <p>One production voice pipeline</p>
          </div>
          <span>
            {summary
              ? `${Object.values(summary).filter((item) => item.configured).length}/3`
              : "—"}
          </span>
        </header>
        {(Object.keys(providerDetails) as ProviderId[]).map((provider) => {
          const item = summary?.[provider];
          const copy = providerDetails[provider];
          return (
            <button
              key={provider}
              type="button"
              className={
                selected === provider ? styles["providerSelected"] : ""
              }
              onClick={() => selectProvider(provider)}
            >
              <span className={styles["providerMark"]}>
                {providerGlyph(provider)}
              </span>
              <span>
                <strong>{copy.name}</strong>
                <small>{copy.role}</small>
              </span>
              <i
                className={
                  item?.configured
                    ? styles["providerConnected"]
                    : styles["providerMissing"]
                }
                aria-label={item?.configured ? "Configured" : "Not configured"}
              />
            </button>
          );
        })}
        <div className={styles["providerRailNote"]}>
          <strong>No model catalog</strong>
          <span>
            Agents use the same Deepgram → Voice Studio → Rumik call path.
          </span>
        </div>
      </aside>

      <section className={styles["providerPanel"]}>
        <div className={styles["providerHeading"]}>
          <div className={styles["providerIdentity"]}>
            <span className={styles["providerMarkLarge"]}>
              {providerGlyph(selected)}
            </span>
            <div>
              <span>{detail.role}</span>
              <h2>{detail.name}</h2>
              <p>{detail.description}</p>
            </div>
          </div>
          <Badge
            className={styles["statusBadge"]}
            appearance="tint"
            color={current?.configured ? "success" : "warning"}
          >
            {current?.configured ? "Configured" : "Not connected"}
          </Badge>
        </div>

        <div className={styles["voicePath"]} aria-label="Production voice path">
          <span className={selected === "vobiz" ? styles["pathActive"] : ""}>
            Vobiz
          </span>
          <i />
          <span
            className={selected === "deepgram" ? styles["pathActive"] : ""}
          >
            Deepgram
          </span>
          <i />
          <span>Voice engine</span>
          <i />
          <span className={selected === "rumik" ? styles["pathActive"] : ""}>
            Rumik
          </span>
        </div>

        <div className={styles["credentialSection"]}>
          <div className={styles["credentialSectionHeader"]}>
            <div>
              <h3>Workspace credentials</h3>
              <p>
                Secret values are encrypted on the server and never returned to
                the browser.
              </p>
            </div>
            {current?.configured ? (
              <div className={styles["credentialHints"]}>
                {current.accountHint ? <span>{current.accountHint}</span> : null}
                <span>{current.secretHint}</span>
                {current.phoneHint ? <span>{current.phoneHint}</span> : null}
              </div>
            ) : null}
          </div>

          {selected === "vobiz" ? (
            <div className={styles["credentialGrid"]}>
              <label>
                <span>Auth ID</span>
                <input
                  value={authId}
                  disabled={!canManage}
                  onChange={(event) => setAuthId(event.target.value)}
                  placeholder="Your Vobiz Auth ID"
                  autoComplete="off"
                />
              </label>
              <label>
                <span>Auth token</span>
                <input
                  type="password"
                  value={authToken}
                  disabled={!canManage}
                  onChange={(event) => setAuthToken(event.target.value)}
                  placeholder="Paste a new auth token"
                  autoComplete="new-password"
                />
              </label>
              <label className={styles["credentialWide"]}>
                <span>Calling number</span>
                <input
                  value={phoneNumber}
                  disabled={!canManage}
                  onChange={(event) => setPhoneNumber(event.target.value)}
                  placeholder="+911234567890"
                  inputMode="tel"
                />
              </label>
            </div>
          ) : (
            <div className={styles["credentialGrid"]}>
              <label className={styles["credentialWide"]}>
                <span>{detail.name} API key</span>
                <input
                  type="password"
                  value={apiKey}
                  disabled={!canManage}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={`Paste your ${detail.name} API key`}
                  autoComplete="new-password"
                />
              </label>
            </div>
          )}

          {message ? (
            <p
              className={
                status === "error"
                  ? styles["credentialError"]
                  : styles["credentialMessage"]
              }
              role="status"
            >
              {message}
            </p>
          ) : null}

          <div className={styles["credentialActions"]}>
            <Button
              className={styles["blackButton"]}
              appearance="primary"
              disabled={!canSave}
              onClick={() => void saveConnection()}
            >
              {status === "saving"
                ? "Saving"
                : current?.configured
                  ? "Replace credentials"
                  : "Save connection"}
            </Button>
            {current?.source === "workspace" && canManage ? (
              <Button
                appearance="subtle"
                disabled={status === "saving"}
                onClick={() => void removeConnection()}
              >
                Remove workspace key
              </Button>
            ) : null}
            {!canManage ? (
              <span>Only the workspace owner can change provider keys.</span>
            ) : current?.source === "environment" ? (
              <span>Currently loaded from the local environment.</span>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}

function NumbersView({
  provider,
  onOpenConnections,
}: {
  readonly provider: OperationsSnapshot["provider"];
  readonly onOpenConnections: () => void;
}) {
  const [numbers, setNumbers] = useState<readonly VobizPhoneNumber[]>([]);
  const [inventoryStatus, setInventoryStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const ready = provider.vobizConfigured && provider.mediaStreamConfigured;

  useEffect(() => {
    if (!provider.vobizConfigured) {
      return;
    }

    let active = true;
    void fetch("/api/v1/vobiz/numbers", { cache: "no-store" })
      .then(async (response) => {
        const payload: unknown = await response.json();
        const parsed = vobizPhoneNumberSchema.array().safeParse(
          (payload as { readonly data?: unknown } | null)?.data,
        );
        if (!response.ok || !parsed.success) {
          throw new Error("Invalid number inventory response");
        }
        if (active) {
          setNumbers(parsed.data);
          setInventoryStatus("ready");
        }
      })
      .catch(() => {
        if (active) setInventoryStatus("error");
      });

    return () => {
      active = false;
    };
  }, [provider.vobizConfigured]);

  const displayedInventoryStatus =
    provider.vobizConfigured && inventoryStatus === "idle"
      ? "loading"
      : inventoryStatus;

  return (
    <div className={styles["numberWorkspace"]}>
      <section className={styles["numberAccount"]}>
        <div className={styles["numberAccountMark"]}>
          <Phone24Filled />
        </div>
        <div>
          <span>Phone provider</span>
          <h2>Your Vobiz account</h2>
          <p>
            Voice Studio uses only the Vobiz number connected with your own
            credentials.
          </p>
        </div>
        <Badge
          className={styles["statusBadge"]}
          appearance="tint"
          color={ready ? "success" : "warning"}
        >
          {ready ? "Provider ready" : "Configuration required"}
        </Badge>
        <Button appearance="secondary" onClick={onOpenConnections}>
          Manage Vobiz credentials
        </Button>
      </section>

      <section className={styles["numberInventoryPanel"]}>
        <header>
          <div>
            <h2>Available numbers</h2>
            <p>Live inventory returned by the connected Vobiz account.</p>
          </div>
          <span>{numbers.length} numbers</span>
        </header>
        {displayedInventoryStatus === "loading" ? (
          <div className={styles["numberInventoryState"]}>
            Loading your Vobiz number inventory…
          </div>
        ) : displayedInventoryStatus === "error" ? (
          <div className={styles["numberInventoryState"]}>
            Vobiz rejected the credentials or the number inventory request.
          </div>
        ) : numbers.length > 0 ? (
          <div className={styles["numberInventory"]}>
            {numbers.map((number) => (
              <article key={number.id}>
                <div>
                  <span>
                    {number.is_trial_number ? "Trial DID" : "Indian DID"} ·{" "}
                    {number.region ?? number.country}
                  </span>
                  <strong>{number.e164}</strong>
                </div>
                <div>
                  <Badge
                    className={styles["statusBadge"]}
                    appearance="tint"
                    color={
                      number.status === "active" && !number.is_blocked
                        ? "success"
                        : "warning"
                    }
                  >
                    {number.status}
                  </Badge>
                  <small>
                    {number.capabilities.voice ? "Voice enabled" : "No voice"} ·{" "}
                    {number.routing === "default_application"
                      ? "Default XML application route"
                      : number.routing === "direct_application" ||
                          number.application_id
                        ? "Application attached"
                        : "Application unassigned"}
                  </small>
                </div>
              </article>
            ))}
          </div>
        ) : displayedInventoryStatus === "ready" ? (
          <div className={styles["numberInventoryState"]}>
            No numbers are assigned to this Vobiz account.
          </div>
        ) : (
          <div className={styles["numberInventoryState"]}>
            Connect Vobiz in Connections to load your account numbers.
          </div>
        )}
      </section>
    </div>
  );
}

function templateIcon(templateId: CreateAgentInput["templateId"]) {
  if (templateId === "receptionist") return <Call24Filled />;
  if (templateId === "lead_qualifier") return <DataTrending24Filled />;
  if (templateId === "appointment_coordinator") {
    return <CheckmarkCircle24Filled />;
  }
  if (templateId === "renewal_specialist") return <Pulse24Filled />;
  return <Settings24Filled />;
}

function CreateAgentDialog({
  open,
  onOpenChange,
  onCreate,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCreate: (input: CreateAgentInput) => Promise<void>;
}) {
  const [templateId, setTemplateId] =
    useState<CreateAgentInput["templateId"]>("receptionist");
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [direction, setDirection] =
    useState<CreateAgentInput["direction"]>("inbound");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function selectTemplate(nextTemplateId: CreateAgentInput["templateId"]) {
    setTemplateId(nextTemplateId);
    const template = agentTemplates.find(
      (item) => item.id === nextTemplateId,
    );
    if (template) {
      setDirection(template.defaultDirection);
      if (!purpose) setPurpose(template.description);
    }
  }

  async function submit() {
    const result = createAgentInputSchema.safeParse({
      name,
      templateId,
      purpose,
      direction,
    });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Check the agent details.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onCreate(result.data);
      setName("");
      setPurpose("");
      setTemplateId("receptionist");
      setDirection("inbound");
    } catch (saveError: unknown) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "The agent could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(_, data) => {
        onOpenChange(data.open);
        if (!data.open) setError(null);
      }}
    >
      <DialogSurface className={styles["dialogSurface"]}>
        <DialogBody>
          <DialogTitle>Create a voice agent</DialogTitle>
          <DialogContent>
            <p className={styles["dialogIntro"]}>
              Start from a workflow or define a custom job. This saves a real
              draft to the workspace.
            </p>
            <fieldset className={styles["templateFieldset"]}>
              <legend>Workflow template</legend>
              <div className={styles["templateGrid"]}>
                {agentTemplates.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    className={
                      templateId === template.id
                        ? styles["templateSelected"]
                        : ""
                    }
                    onClick={() => selectTemplate(template.id)}
                  >
                    <span className={styles["templateIcon"]}>
                      {templateIcon(template.id)}
                    </span>
                    <strong>{template.name}</strong>
                    <span>{template.description}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <div className={styles["formGrid"]}>
              <label>
                <span>Agent name</span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="For example, Front Desk"
                />
              </label>
              <label>
                <span>Call direction</span>
                <select
                  value={direction}
                  onChange={(event) =>
                    setDirection(
                      event.target.value as CreateAgentInput["direction"],
                    )
                  }
                >
                  <option value="inbound">Inbound</option>
                  <option value="outbound">Outbound</option>
                  <option value="both">Inbound and outbound</option>
                </select>
              </label>
              <label className={styles["formWide"]}>
                <span>What should this agent accomplish?</span>
                <textarea
                  value={purpose}
                  onChange={(event) => setPurpose(event.target.value)}
                  rows={3}
                  placeholder="Describe the job, handoff conditions, and desired outcome."
                />
              </label>
              <div
                className={`${styles["formWide"]} ${styles["fixedPipeline"]}`}
              >
                <span>Production voice pipeline</span>
                <strong>Vobiz → Deepgram → Voice Studio → Rumik</strong>
                <small>
                  Provider credentials are managed once for the workspace.
                </small>
              </div>
            </div>
            {error ? (
              <p className={styles["formError"]} role="alert">
                {error}
              </p>
            ) : null}
          </DialogContent>
          <DialogActions>
            <Button
              appearance="secondary"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              className={styles["blackButton"]}
              appearance="primary"
              disabled={saving}
              onClick={() => void submit()}
            >
              {saving ? "Saving agent" : "Create draft agent"}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
