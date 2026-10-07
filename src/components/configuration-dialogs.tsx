"use client";

import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
} from "@fluentui/react-components";
import { useState } from "react";
import {
  agentPolicySchema,
  updateAgentInputSchema,
  updatePipelineInputSchema,
  type AgentPolicy,
  type OutboundIntent,
  type PipelineDefinition,
  type PipelineStageDefinition,
  type UpdateAgentInput,
  type VoiceAgent,
  type WorkflowBlock,
} from "@/domain/voice-studio";
import { intentLabels } from "@/data/catalog";
import styles from "./configuration-dialogs.module.css";

const languages = [
  ["en", "English"],
  ["hi", "Hindi"],
  ["gu", "Gujarati"],
  ["ta", "Tamil"],
  ["te", "Telugu"],
  ["kn", "Kannada"],
  ["ml", "Malayalam"],
  ["mr", "Marathi"],
] as const;

const protectedData = [
  ["otp", "OTP / verification codes"],
  ["password", "Passwords"],
  ["payment_card", "Payment card details"],
  ["government_id", "Government IDs"],
  ["bank_account", "Bank account details"],
] as const;

const workflowNames: Record<WorkflowBlock["id"], string> = {
  disclose_and_greet: "Disclose & greet",
  identify_intent: "Identify intent",
  collect_contact: "Collect approved details",
  resolve_or_qualify: "Resolve or qualify",
  confirm_next_step: "Confirm next step",
  crm_disposition: "Propose CRM outcome",
  close_or_handoff: "Close or hand off",
};

function lines(value: string): string[] {
  return value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function PipelineManagerDialog({
  open,
  pipeline,
  leadCounts,
  onOpenChange,
  onSaved,
}: {
  readonly open: boolean;
  readonly pipeline: PipelineDefinition | null;
  readonly leadCounts: Readonly<Record<string, number>>;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved: (message: string) => void;
}) {
  const [name, setName] = useState(pipeline?.name ?? "");
  const [defaultStageId, setDefaultStageId] = useState(
    pipeline?.defaultStageId ?? "",
  );
  const [stages, setStages] = useState<PipelineStageDefinition[]>(
    pipeline ? [...pipeline.stages] : [],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function patchStage(
    id: string,
    patch: Partial<PipelineStageDefinition>,
  ) {
    setStages((current) =>
      current.map((stage) => (stage.id === id ? { ...stage, ...patch } : stage)),
    );
  }

  function moveStage(index: number, offset: -1 | 1) {
    const target = index + offset;
    if (target < 0 || target >= stages.length) return;
    setStages((current) => {
      const next = [...current];
      const [stage] = next.splice(index, 1);
      if (stage) next.splice(target, 0, stage);
      return next;
    });
  }

  function addStage() {
    const id = `custom_${crypto.randomUUID().slice(0, 8)}`;
    setStages((current) => [
      ...current,
      {
        id,
        name: "New stage",
        color: "slate",
        category: "open",
        visible: true,
      },
    ]);
  }

  function removeStage(id: string) {
    if ((leadCounts[id] ?? 0) > 0) {
      setError("Move the stage's leads before removing it. You can hide it now.");
      return;
    }
    setStages((current) => current.filter((stage) => stage.id !== id));
    if (defaultStageId === id) {
      setDefaultStageId(stages.find((stage) => stage.id !== id)?.id ?? "");
    }
  }

  async function save() {
    if (!pipeline) return;
    const input = updatePipelineInputSchema.safeParse({
      name,
      defaultStageId,
      expectedRevision: pipeline.revision,
      stages,
    });
    if (!input.success) {
      setError(input.error.issues[0]?.message ?? "Check the pipeline stages.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1/pipelines/${pipeline.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input.data),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          (payload as { readonly error?: string }).error ??
            "Pipeline update failed.",
        );
      }
      onOpenChange(false);
      onSaved("Pipeline stages and visibility were updated.");
    } catch (saveError: unknown) {
      setError(
        saveError instanceof Error ? saveError.message : "Pipeline update failed.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(_, data) => onOpenChange(data.open)}>
      <DialogSurface className={styles["wideDialog"]}>
        <DialogBody>
          <DialogTitle>Manage pipeline</DialogTitle>
          <DialogContent>
            <p className={styles["intro"]}>
              Only visible stages appear on the board. Stage IDs remain stable
              when labels and order change.
            </p>
            <div className={styles["pipelineMeta"]}>
              <label>
                <span>Pipeline name</span>
                <input value={name} onChange={(event) => setName(event.target.value)} />
              </label>
              <label>
                <span>Entry stage</span>
                <select
                  value={defaultStageId}
                  onChange={(event) => setDefaultStageId(event.target.value)}
                >
                  {stages.map((stage) => (
                    <option key={stage.id} value={stage.id}>
                      {stage.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className={styles["stageList"]}>
              {stages.map((stage, index) => (
                <div key={stage.id} className={styles["stageRow"]}>
                  <div className={styles["reorder"]}>
                    <button
                      type="button"
                      disabled={index === 0}
                      aria-label={`Move ${stage.name} left`}
                      onClick={() => moveStage(index, -1)}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      disabled={index === stages.length - 1}
                      aria-label={`Move ${stage.name} right`}
                      onClick={() => moveStage(index, 1)}
                    >
                      →
                    </button>
                  </div>
                  <input
                    aria-label="Stage name"
                    value={stage.name}
                    onChange={(event) =>
                      patchStage(stage.id, { name: event.target.value })
                    }
                  />
                  <select
                    aria-label="Stage type"
                    value={stage.category}
                    onChange={(event) =>
                      patchStage(stage.id, {
                        category: event.target
                          .value as PipelineStageDefinition["category"],
                      })
                    }
                  >
                    <option value="open">Open</option>
                    <option value="won">Won</option>
                    <option value="lost">Lost</option>
                  </select>
                  <select
                    aria-label="Stage color"
                    value={stage.color}
                    onChange={(event) =>
                      patchStage(stage.id, {
                        color: event.target
                          .value as PipelineStageDefinition["color"],
                      })
                    }
                  >
                    <option value="blue">Blue</option>
                    <option value="amber">Amber</option>
                    <option value="violet">Violet</option>
                    <option value="green">Green</option>
                    <option value="red">Red</option>
                    <option value="slate">Slate</option>
                  </select>
                  <label className={styles["visibility"]}>
                    <input
                      type="checkbox"
                      checked={stage.visible}
                      onChange={(event) =>
                        patchStage(stage.id, { visible: event.target.checked })
                      }
                    />
                    Visible
                  </label>
                  <span className={styles["leadCount"]}>
                    {leadCounts[stage.id] ?? 0} leads
                  </span>
                  <button
                    className={styles["remove"]}
                    type="button"
                    disabled={stages.length <= 2}
                    onClick={() => removeStage(stage.id)}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <Button appearance="secondary" onClick={addStage}>
              Add custom stage
            </Button>
            {error ? <p className={styles["error"]}>{error}</p> : null}
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button appearance="primary" disabled={saving} onClick={() => void save()}>
              {saving ? "Saving" : "Save pipeline"}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

export function AgentSettingsDialog({
  open,
  agent,
  pipeline,
  onOpenChange,
  onSaved,
}: {
  readonly open: boolean;
  readonly agent: VoiceAgent | null;
  readonly pipeline: PipelineDefinition | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved: (message: string) => void;
}) {
  const [purpose, setPurpose] = useState(agent?.purpose ?? "");
  const [status, setStatus] = useState<VoiceAgent["status"]>(
    agent?.status ?? "draft",
  );
  const [policy, setPolicy] = useState<AgentPolicy | null>(
    agent ? { ...agent.policy } : null,
  );
  const [workflow, setWorkflow] = useState<WorkflowBlock[]>(
    agent?.workflow.map((block) => ({ ...block })) ?? [],
  );
  const [crm, setCrm] = useState<VoiceAgent["crm"] | null>(
    agent
      ? {
          ...agent.crm,
          mappings: agent.crm.mappings.map((mapping) => ({ ...mapping })),
        }
      : null,
  );
  const [allowedTopics, setAllowedTopics] = useState(
    agent?.policy.allowedTopics.join("\n") ?? "",
  );
  const [forbiddenTopics, setForbiddenTopics] = useState(
    agent?.policy.forbiddenTopics.join("\n") ?? "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleLanguage(code: AgentPolicy["supportedLanguages"][number]) {
    if (!policy) return;
    const present = policy.supportedLanguages.includes(code);
    const next = present
      ? policy.supportedLanguages.filter((item) => item !== code)
      : [...policy.supportedLanguages, code];
    if (next.length > 0) setPolicy({ ...policy, supportedLanguages: next });
  }

  function toggleProtected(field: AgentPolicy["prohibitedData"][number]) {
    if (!policy) return;
    const present = policy.prohibitedData.includes(field);
    setPolicy({
      ...policy,
      prohibitedData: present
        ? policy.prohibitedData.filter((item) => item !== field)
        : [...policy.prohibitedData, field],
    });
  }

  function moveWorkflow(index: number, offset: -1 | 1) {
    const target = index + offset;
    if (target < 0 || target >= workflow.length) return;
    setWorkflow((current) => {
      const next = [...current];
      const [block] = next.splice(index, 1);
      if (block) next.splice(target, 0, block);
      return next;
    });
  }

  function toggleOutboundIntent(intent: OutboundIntent) {
    if (!policy) return;
    const present = policy.allowedOutboundIntents.includes(intent);
    const next = present
      ? policy.allowedOutboundIntents.filter((item) => item !== intent)
      : [...policy.allowedOutboundIntents, intent];
    if (next.length > 0) {
      setPolicy({ ...policy, allowedOutboundIntents: next });
    }
  }

  async function save() {
    if (!agent || !policy || !crm) return;
    const parsedPolicy = agentPolicySchema.safeParse({
      ...policy,
      allowedTopics: lines(allowedTopics),
      forbiddenTopics: lines(forbiddenTopics),
    });
    const input = updateAgentInputSchema.safeParse({
      purpose,
      status,
      policy: parsedPolicy.success ? parsedPolicy.data : null,
      workflow,
      crm,
    });
    if (!parsedPolicy.success) {
      setError(parsedPolicy.error.issues[0]?.message ?? "Check the policy.");
      return;
    }
    if (!input.success) {
      setError(input.error.issues[0]?.message ?? "Check the agent configuration.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1/agents/${agent.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input.data satisfies UpdateAgentInput),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          (payload as { readonly message?: string }).message ??
            "Agent update failed.",
        );
      }
      onOpenChange(false);
      onSaved(`${agent.name} boundaries and workflow were updated.`);
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : "Agent update failed.");
    } finally {
      setSaving(false);
    }
  }

  if (!agent || !policy || !crm) return null;

  return (
    <Dialog open={open} onOpenChange={(_, data) => onOpenChange(data.open)}>
      <DialogSurface className={styles["agentDialog"]}>
        <DialogBody>
          <DialogTitle>{agent.name} · operating policy</DialogTitle>
          <DialogContent className={styles["agentContent"]}>
            <section>
              <h3>Identity & deployment</h3>
              <div className={styles["twoColumn"]}>
                <label>
                  <span>Status</span>
                  <select
                    value={status}
                    onChange={(event) =>
                      setStatus(event.target.value as VoiceAgent["status"])
                    }
                  >
                    <option value="draft">Draft</option>
                    <option value="live">Live</option>
                    <option value="paused">Paused</option>
                  </select>
                </label>
                <label className={styles["checkline"]}>
                  <input
                    type="checkbox"
                    checked={policy.discloseAi}
                    onChange={(event) =>
                      setPolicy({ ...policy, discloseAi: event.target.checked })
                    }
                  />
                  Disclose AI identity at call start
                </label>
              </div>
              <label>
                <span>Assigned purpose</span>
                <textarea
                  rows={3}
                  value={purpose}
                  onChange={(event) => setPurpose(event.target.value)}
                />
              </label>
            </section>

            <section>
              <h3>Languages & scope</h3>
              <div className={styles["chips"]}>
                {languages.map(([code, label]) => (
                  <label key={code}>
                    <input
                      type="checkbox"
                      checked={policy.supportedLanguages.includes(code)}
                      onChange={() => toggleLanguage(code)}
                    />
                    {label}
                  </label>
                ))}
              </div>
              <div className={styles["twoColumn"]}>
                <label>
                  <span>Allowed topics · one per line</span>
                  <textarea
                    rows={5}
                    value={allowedTopics}
                    onChange={(event) => setAllowedTopics(event.target.value)}
                  />
                </label>
                <label>
                  <span>Forbidden topics / claims · one per line</span>
                  <textarea
                    rows={5}
                    value={forbiddenTopics}
                    onChange={(event) => setForbiddenTopics(event.target.value)}
                  />
                </label>
              </div>
              <label>
                <span>When outside scope</span>
                <select
                  value={policy.outOfScopeBehavior}
                  onChange={(event) =>
                    setPolicy({
                      ...policy,
                      outOfScopeBehavior: event.target
                        .value as AgentPolicy["outOfScopeBehavior"],
                    })
                  }
                >
                  <option value="clarify">Clarify once</option>
                  <option value="take_message">Take a message</option>
                  <option value="handoff">Human handoff</option>
                  <option value="decline">Politely decline</option>
                </select>
              </label>
            </section>

            <section>
              <h3>Hard data boundaries</h3>
              <p className={styles["sectionHint"]}>
                A deterministic output check blocks replies that request selected
                sensitive data.
              </p>
              <div className={styles["chips"]}>
                {protectedData.map(([field, label]) => (
                  <label key={field}>
                    <input
                      type="checkbox"
                      checked={policy.prohibitedData.includes(field)}
                      onChange={() => toggleProtected(field)}
                    />
                    Block {label}
                  </label>
                ))}
              </div>
              <div className={styles["threeColumn"]}>
                <label>
                  <span>Max call</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={policy.maxCallMinutes}
                    onChange={(event) =>
                      setPolicy({
                        ...policy,
                        maxCallMinutes: Number(event.target.value),
                      })
                    }
                  />
                </label>
                <label>
                  <span>Max turns</span>
                  <input
                    type="number"
                    min={2}
                    max={100}
                    value={policy.maxTurns}
                    onChange={(event) =>
                      setPolicy({ ...policy, maxTurns: Number(event.target.value) })
                    }
                  />
                </label>
                <label>
                  <span>Reply character limit</span>
                  <input
                    type="number"
                    min={80}
                    max={600}
                    value={policy.maxReplyCharacters}
                    onChange={(event) =>
                      setPolicy({
                        ...policy,
                        maxReplyCharacters: Number(event.target.value),
                      })
                    }
                  />
                </label>
              </div>
            </section>

            <section>
              <h3>Outbound safety</h3>
              <p className={styles["sectionHint"]}>
                Every dial also requires a consent or lawful-basis reference.
                Suppressed contacts, excess attempts, and calls outside this
                window are rejected before Vobiz is called.
              </p>
              <div className={styles["chips"]}>
                {Object.entries(intentLabels).map(([intent, label]) => (
                  <label key={intent}>
                    <input
                      type="checkbox"
                      checked={policy.allowedOutboundIntents.includes(
                        intent as OutboundIntent,
                      )}
                      onChange={() =>
                        toggleOutboundIntent(intent as OutboundIntent)
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
              <div className={styles["threeColumn"]}>
                <label>
                  <span>Calling timezone</span>
                  <input
                    value={policy.callingTimezone}
                    onChange={(event) =>
                      setPolicy({
                        ...policy,
                        callingTimezone: event.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  <span>Allowed hours</span>
                  <div className={styles["hourRange"]}>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={policy.callingWindowStartHour}
                      onChange={(event) =>
                        setPolicy({
                          ...policy,
                          callingWindowStartHour: Number(event.target.value),
                        })
                      }
                    />
                    <span>to</span>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={policy.callingWindowEndHour}
                      onChange={(event) =>
                        setPolicy({
                          ...policy,
                          callingWindowEndHour: Number(event.target.value),
                        })
                      }
                    />
                  </div>
                </label>
                <label>
                  <span>Maximum attempts</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={policy.maxOutboundAttempts}
                    onChange={(event) =>
                      setPolicy({
                        ...policy,
                        maxOutboundAttempts: Number(event.target.value),
                      })
                    }
                  />
                </label>
              </div>
            </section>

            <section>
              <h3>Ordered call flow</h3>
              <div className={styles["workflow"]}>
                {workflow.map((block, index) => (
                  <div key={block.id}>
                    <div className={styles["workflowOrder"]}>
                      <button
                        type="button"
                        disabled={index === 0}
                        aria-label={`Move ${workflowNames[block.id]} earlier`}
                        onClick={() => moveWorkflow(index, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={index === workflow.length - 1}
                        aria-label={`Move ${workflowNames[block.id]} later`}
                        onClick={() => moveWorkflow(index, 1)}
                      >
                        ↓
                      </button>
                    </div>
                    <label className={styles["checkline"]}>
                      <input
                        type="checkbox"
                        checked={block.enabled}
                        onChange={(event) =>
                          setWorkflow((current) =>
                            current.map((item) =>
                              item.id === block.id
                                ? { ...item, enabled: event.target.checked }
                                : item,
                            ),
                          )
                        }
                      />
                      {workflowNames[block.id]}
                    </label>
                    <input
                      value={block.instruction}
                      onChange={(event) =>
                        setWorkflow((current) =>
                          current.map((item) =>
                            item.id === block.id
                              ? { ...item, instruction: event.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h3>CRM decision rules</h3>
              <p className={styles["sectionHint"]}>
                The model proposes an outcome. The server validates this mapping
                before a card moves; review rules never move automatically.
              </p>
              <div className={styles["mappingList"]}>
                {crm.mappings.map((mapping) => (
                  <div key={mapping.disposition}>
                    <strong>{mapping.disposition.replaceAll("_", " ")}</strong>
                    <select
                      value={mapping.stageId}
                      onChange={(event) =>
                        setCrm({
                          ...crm,
                          mappings: crm.mappings.map((item) =>
                            item.disposition === mapping.disposition
                              ? { ...item, stageId: event.target.value }
                              : item,
                          ),
                        })
                      }
                    >
                      {pipeline?.stages.map((stage) => (
                        <option key={stage.id} value={stage.id}>
                          {stage.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={mapping.mode}
                      onChange={(event) =>
                        setCrm({
                          ...crm,
                          mappings: crm.mappings.map((item) =>
                            item.disposition === mapping.disposition
                              ? {
                                  ...item,
                                  mode: event.target.value as
                                    | "automatic"
                                    | "review",
                                }
                              : item,
                          ),
                        })
                      }
                    >
                      <option value="automatic">Automatic</option>
                      <option value="review">Manual review</option>
                    </select>
                  </div>
                ))}
              </div>
            </section>
            {error ? <p className={styles["error"]}>{error}</p> : null}
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button appearance="primary" disabled={saving} onClick={() => void save()}>
              {saving ? "Saving" : "Save agent policy"}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
