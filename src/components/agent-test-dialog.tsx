"use client";

import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
} from "@fluentui/react-components";
import {
  Call24Regular,
  CheckmarkCircle20Regular,
  Delete24Regular,
  Mic24Regular,
  Speaker224Regular,
  Stop24Regular,
} from "@fluentui/react-icons";
import { useEffect, useRef, useState } from "react";
import {
  agentTestResponseSchema,
  agentTestCallReadinessSchema,
  callDiagnosticsResponseSchema,
  type AgentTestCallReadiness,
  type AgentTestResponse,
  type AgentTestTurn,
  type CallDiagnosticEvent,
  type VoiceAgent,
} from "@/domain/voice-studio";
import styles from "./agent-test-dialog.module.css";

type TestStatus =
  | "idle"
  | "requesting_microphone"
  | "listening"
  | "processing"
  | "speaking"
  | "error";
type TestMode = "browser" | "phone";

function recorderMimeType(): string | undefined {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

function statusLabel(status: TestStatus): string {
  if (status === "requesting_microphone") return "Allow microphone";
  if (status === "listening") return "Listening";
  if (status === "processing") return "Thinking";
  if (status === "speaking") return "Speaking";
  if (status === "error") return "Needs attention";
  return "Ready";
}

function latencyLabel(milliseconds: number): string {
  return milliseconds >= 1_000
    ? `${(milliseconds / 1_000).toFixed(2)}s`
    : `${milliseconds}ms`;
}

function decodeAudio(base64: string, mimeType: string): string {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

export function AgentTestDialog({
  agent,
  open,
  onOpenChange,
}: {
  readonly agent: VoiceAgent | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const [status, setStatus] = useState<TestStatus>("idle");
  const [mode, setMode] = useState<TestMode>("browser");
  const [turns, setTurns] = useState<readonly AgentTestTurn[]>([]);
  const [lastResult, setLastResult] = useState<AgentTestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const turnsRef = useRef<readonly AgentTestTurn[]>([]);

  function releaseAudio() {
    audioRef.current?.pause();
    audioRef.current = null;
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }

  function stopRecorder() {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.stream.getTracks().forEach((track) => track.stop());
      recorder.stop();
    }
    recorderRef.current = null;
  }

  useEffect(
    () => () => {
      stopRecorder();
      releaseAudio();
    },
    [],
  );

  async function submitTurn(audio: Blob, filename: string) {
    if (!agent) return;
    setStatus("processing");
    setError(null);

    const form = new FormData();
    form.set("agentId", agent.id);
    form.set("history", JSON.stringify(turnsRef.current));
    form.set("audio", audio, filename);

    try {
      const response = await fetch("/api/v1/agent-test/turn", {
        method: "POST",
        body: form,
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message =
          payload &&
          typeof payload === "object" &&
          "message" in payload &&
          typeof payload.message === "string"
            ? payload.message
            : "The agent could not complete this turn.";
        throw new Error(message);
      }

      const result = agentTestResponseSchema.parse(
        (payload as { readonly data?: unknown }).data,
      );
      const nextTurns: readonly AgentTestTurn[] = [
        ...turnsRef.current,
        { role: "user", content: result.transcript },
        { role: "assistant", content: result.reply },
      ];
      turnsRef.current = nextTurns.slice(-12);
      setTurns(turnsRef.current);
      setLastResult(result);

      releaseAudio();
      const audioUrl = decodeAudio(result.audioBase64, result.audioMimeType);
      audioUrlRef.current = audioUrl;
      const player = new Audio(audioUrl);
      audioRef.current = player;
      player.onended = () => setStatus("idle");
      player.onerror = () => {
        setStatus("error");
        setError("The reply was generated, but the browser could not play it.");
      };
      setStatus("speaking");
      await player.play();
    } catch (turnError: unknown) {
      setStatus("error");
      setError(
        turnError instanceof Error
          ? turnError.message
          : "The agent could not complete this turn.",
      );
    }
  }

  async function startListening() {
    if (!agent || status === "processing") return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setStatus("error");
      setError("This browser does not support microphone recording.");
      return;
    }

    releaseAudio();
    setStatus("requesting_microphone");
    setError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const mimeType = recorderMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        const blob = new Blob(chunks, {
          type: recorder.mimeType || "audio/webm",
        });
        const extension = recorder.mimeType.includes("mp4") ? "m4a" : "webm";
        if (blob.size > 0) {
          void submitTurn(blob, `browser-turn.${extension}`);
        } else {
          setStatus("error");
          setError("No audio was captured. Please try again.");
        }
      };
      recorder.onerror = () => {
        stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        setStatus("error");
        setError("The browser stopped recording unexpectedly.");
      };
      recorderRef.current = recorder;
      recorder.start();
      setStatus("listening");
    } catch {
      setStatus("error");
      setError("Microphone access was not granted.");
    }
  }

  function finishListening() {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") {
      setStatus("processing");
      recorder.stop();
    }
  }

  function clearConversation() {
    releaseAudio();
    turnsRef.current = [];
    setTurns([]);
    setLastResult(null);
    setError(null);
    setStatus("idle");
  }

  function close() {
    stopRecorder();
    releaseAudio();
    setStatus("idle");
    setMode("browser");
    setError(null);
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(_, data) => {
        if (!data.open) close();
      }}
    >
      <DialogSurface className={styles["surface"]}>
        <DialogBody>
          <DialogTitle>
            <div className={styles["title"]}>
              <div>
                <span>Browser voice test</span>
                <strong>{agent?.name ?? "Voice agent"}</strong>
              </div>
              <Badge
                appearance="tint"
                color={
                  mode === "phone"
                    ? "informative"
                    : status === "error"
                    ? "danger"
                    : status === "idle"
                      ? "success"
                      : "informative"
                }
              >
                {mode === "phone" ? "Phone test" : statusLabel(status)}
              </Badge>
            </div>
          </DialogTitle>
          <div className={styles["modeSwitch"]}>
            <button
              type="button"
              data-active={mode === "browser"}
              onClick={() => setMode("browser")}
            >
              <Mic24Regular />
              Browser microphone
            </button>
            <button
              type="button"
              data-active={mode === "phone"}
              onClick={() => {
                stopRecorder();
                releaseAudio();
                setStatus("idle");
                setMode("phone");
              }}
            >
              <Call24Regular />
              Call my phone
            </button>
          </div>

          {mode === "browser" ? (
            <DialogContent className={styles["content"]}>
              <section className={styles["conversation"]}>
                {turns.length === 0 ? (
                  <div className={styles["empty"]}>
                    <div className={styles["orb"]} aria-hidden="true">
                      <Mic24Regular />
                    </div>
                    <h3>Talk to {agent?.name ?? "your agent"}</h3>
                    <p>
                      Ask a real receptionist question in English, Hindi, or
                      Hinglish. Nothing is dialled and no appointment is
                      actually booked during this test.
                    </p>
                  </div>
                ) : (
                  <div className={styles["turns"]}>
                    {turns.map((turn, index) => (
                      <article
                        key={`${turn.role}-${index}`}
                        data-role={turn.role}
                      >
                        <span>{turn.role === "user" ? "You" : agent?.name}</span>
                        <p>{turn.content}</p>
                      </article>
                    ))}
                  </div>
                )}
                {status === "processing" ? (
                  <div className={styles["processing"]}>
                    <span />
                    <span />
                    <span />
                    Transcribing and preparing the reply
                  </div>
                ) : null}
              </section>

              <aside className={styles["sidePanel"]}>
                <div className={styles["stackLabel"]}>Live stack</div>
                <dl className={styles["stack"]}>
                  <div>
                    <dt>Listen</dt>
                    <dd>Deepgram Flux / Groq Whisper</dd>
                  </div>
                  <div>
                    <dt>Reason</dt>
                    <dd>{lastResult?.model ?? "Groq GPT-OSS 20B"}</dd>
                  </div>
                  <div>
                    <dt>Speak</dt>
                    <dd>Rumik Silk Muga</dd>
                  </div>
                  <div>
                    <dt>Language</dt>
                    <dd>{lastResult?.detectedLanguage ?? "Auto detect"}</dd>
                  </div>
                </dl>

                <div className={styles["stackLabel"]}>Last turn latency</div>
                {lastResult ? (
                  <dl className={styles["latency"]}>
                    {lastResult.latency.audioTurnMs === undefined ? (
                      <>
                        <div>
                          <dt>Speech to text</dt>
                          <dd>{latencyLabel(lastResult.latency.sttMs)}</dd>
                        </div>
                        <div>
                          <dt>LLM response</dt>
                          <dd>{latencyLabel(lastResult.latency.llmMs)}</dd>
                        </div>
                      </>
                    ) : (
                      <div>
                        <dt>Audio understanding + reply</dt>
                        <dd>
                          {latencyLabel(lastResult.latency.audioTurnMs)}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>Voice generation</dt>
                      <dd>{latencyLabel(lastResult.latency.ttsMs)}</dd>
                    </div>
                    <div data-total>
                      <dt>Turn total</dt>
                      <dd>{latencyLabel(lastResult.latency.totalMs)}</dd>
                    </div>
                  </dl>
                ) : (
                  <p className={styles["latencyEmpty"]}>
                    Measured timings appear after the first reply.
                  </p>
                )}
              </aside>
            </DialogContent>
          ) : (
            <PhoneTestPanel agent={agent} open={open} />
          )}

          {error ? (
            <p className={styles["error"]} role="alert">
              {error}
            </p>
          ) : null}

          {mode === "browser" ? (
            <div className={styles["controls"]}>
              <Button
                appearance="subtle"
                icon={<Delete24Regular />}
                disabled={turns.length === 0 || status === "processing"}
                onClick={clearConversation}
              >
                Clear
              </Button>
              {status === "listening" ? (
                <Button
                  className={styles["stopButton"]}
                  appearance="primary"
                  size="large"
                  icon={<Stop24Regular />}
                  onClick={finishListening}
                >
                  Stop and send
                </Button>
              ) : (
                <Button
                  className={styles["talkButton"]}
                  appearance="primary"
                  size="large"
                  icon={
                    status === "speaking" ? (
                      <Speaker224Regular />
                    ) : (
                      <Mic24Regular />
                    )
                  }
                  disabled={
                    status === "processing" ||
                    status === "requesting_microphone" ||
                    !agent
                  }
                  onClick={() => void startListening()}
                >
                  {status === "speaking"
                    ? "Interrupt and talk"
                    : "Start talking"}
                </Button>
              )}
              <Button appearance="secondary" onClick={close}>
                Close
              </Button>
            </div>
          ) : (
            <div className={styles["phoneFooter"]}>
              <Button appearance="secondary" onClick={close}>
                Close
              </Button>
            </div>
          )}
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

const readinessLabels: ReadonlyArray<{
  readonly key: keyof AgentTestCallReadiness["checks"];
  readonly label: string;
}> = [
  { key: "credentials", label: "Vobiz account authenticated" },
  { key: "sourceNumber", label: "Source number configured" },
  { key: "sourceNumberVerified", label: "Source number found in inventory" },
  { key: "publicCallbacks", label: "Public HTTPS callbacks configured" },
  { key: "mediaStream", label: "Public WSS media bridge configured" },
  { key: "xmlApplication", label: "Inbound XML application configured" },
  { key: "deepgramFlux", label: "Deepgram Flux streaming connected" },
  { key: "groqSpeech", label: "Groq speech transcription connected" },
  { key: "groqReply", label: "Groq reply model connected" },
  { key: "rumikVoice", label: "Rumik voice configured" },
  { key: "liveDialingEnabled", label: "Live dialing explicitly enabled" },
];

function PhoneTestPanel({
  agent,
  open,
}: {
  readonly agent: VoiceAgent | null;
  readonly open: boolean;
}) {
  const [readiness, setReadiness] =
    useState<AgentTestCallReadiness | null>(null);
  const [destination, setDestination] = useState("");
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dialing, setDialing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<
    readonly CallDiagnosticEvent[]
  >([]);

  async function loadReadiness() {
    setLoading(true);
    setMessage(null);
    try {
      const response = await fetch("/api/v1/agent-test/call", {
        cache: "no-store",
      });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error("Could not check phone readiness.");
      const parsed = agentTestCallReadinessSchema.parse(
        (payload as { readonly data?: unknown }).data,
      );
      setReadiness(parsed);
    } catch (readinessError: unknown) {
      setMessage(
        readinessError instanceof Error
          ? readinessError.message
          : "Could not check phone readiness.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch("/api/v1/agent-test/call", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload: unknown = await response.json();
        if (!response.ok) throw new Error("Could not check phone readiness.");
        return agentTestCallReadinessSchema.parse(
          (payload as { readonly data?: unknown }).data,
        );
      })
      .then((parsed) => {
        setReadiness(parsed);
        setMessage(null);
      })
      .catch((readinessError: unknown) => {
        if (controller.signal.aborted) return;
        setMessage(
          readinessError instanceof Error
            ? readinessError.message
            : "Could not check phone readiness.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const loadDiagnostics = async () => {
      try {
        const response = await fetch("/api/v1/agent-test/diagnostics?limit=24", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const payload: unknown = await response.json();
        const parsed = callDiagnosticsResponseSchema.parse(
          (payload as { readonly data?: unknown }).data,
        );
        setDiagnostics(parsed.items);
      } catch {
        // The readiness view remains usable if local diagnostics are unavailable.
      }
    };
    void loadDiagnostics();
    const interval = window.setInterval(() => void loadDiagnostics(), 1_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [open]);

  async function startCall() {
    if (!agent || !readiness?.ready || !consent) return;
    setDialing(true);
    setMessage(null);
    try {
      const response = await fetch("/api/v1/agent-test/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentId: agent.id,
          to: destination.trim(),
          consent: true,
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const detail =
          payload &&
          typeof payload === "object" &&
          "message" in payload &&
          typeof payload.message === "string"
            ? payload.message
            : "The test call could not start.";
        throw new Error(detail);
      }
      setMessage("Test call started. Keep this page open to watch call activity.");
    } catch (callError: unknown) {
      setMessage(
        callError instanceof Error
          ? callError.message
          : "The test call could not start.",
      );
    } finally {
      setDialing(false);
    }
  }

  const destinationValid = /^\+[1-9]\d{7,14}$/.test(destination.trim());

  return (
    <DialogContent className={styles["phoneContent"]}>
      <section className={styles["phoneForm"]}>
        <div className={styles["phoneIcon"]}>
          <Call24Regular />
        </div>
        <div>
          <span className={styles["eyebrow"]}>Real outbound test</span>
          <h3>Have {agent?.name ?? "the agent"} call your phone</h3>
          <p>
            This places a real carrier call through Vobiz and connects it to the
            Deepgram Flux, Groq, and Rumik conversation stack.
          </p>
        </div>
        <label className={styles["destinationField"]}>
          <span>Destination number</span>
          <input
            type="tel"
            value={destination}
            onChange={(event) => setDestination(event.target.value)}
            placeholder="+971501234567"
            autoComplete="tel"
          />
          <small>Include country code in E.164 format.</small>
        </label>
        <div className={styles["routeSummary"]}>
          <div>
            <span>From</span>
            <strong>{readiness?.sourceNumber ?? "Not configured"}</strong>
          </div>
          <i />
          <div>
            <span>Agent</span>
            <strong>{agent?.name ?? "Not selected"}</strong>
          </div>
          <i />
          <div>
            <span>To</span>
            <strong>{destinationValid ? destination.trim() : "Your phone"}</strong>
          </div>
        </div>
        <label className={styles["consent"]}>
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
          />
          <span>
            I own or control this destination and consent to receiving this test
            call now.
          </span>
        </label>
        <Button
          className={styles["callButton"]}
          appearance="primary"
          size="large"
          icon={<Call24Regular />}
          disabled={
            dialing ||
            !readiness?.ready ||
            !destinationValid ||
            !consent ||
            !agent
          }
          onClick={() => void startCall()}
        >
          {dialing
            ? "Starting call"
            : readiness?.ready
              ? "Call this phone"
              : "Complete setup to call"}
        </Button>
        {message ? (
          <p className={styles["phoneMessage"]} role="status">
            {message}
          </p>
        ) : null}
      </section>

      <aside className={styles["readinessPanel"]}>
        <div className={styles["readinessHeader"]}>
          <div>
            <span className={styles["eyebrow"]}>Readiness</span>
            <strong>
              {loading
                ? "Checking"
                : readiness?.ready
                  ? "Ready to dial"
                  : "Setup incomplete"}
            </strong>
          </div>
          <Button
            appearance="subtle"
            size="small"
            disabled={loading}
            onClick={() => void loadReadiness()}
          >
            Refresh
          </Button>
        </div>
        <ul className={styles["checkList"]}>
          {readinessLabels.map((item) => {
            const complete = readiness?.checks[item.key] ?? false;
            return (
              <li key={item.key} data-complete={complete}>
                <CheckmarkCircle20Regular />
                <span>{item.label}</span>
              </li>
            );
          })}
        </ul>
        {!readiness?.ready && !loading ? (
          <p className={styles["blockedNote"]}>
            The call button stays locked until every check passes. No carrier
            call can leave accidentally.
          </p>
        ) : null}
        <div className={styles["traceHeader"]}>
          <div>
            <span className={styles["eyebrow"]}>Live call trace</span>
            <strong>Audio → transcript → reply</strong>
          </div>
          <span data-live={diagnostics.length > 0}>
            {diagnostics.length > 0 ? "Live" : "Waiting"}
          </span>
        </div>
        <ol className={styles["traceList"]}>
          {diagnostics.length === 0 ? (
            <li data-empty>
              Place or receive a call. Each media, transcription, and AI step
              will appear here.
            </li>
          ) : (
            diagnostics.slice(0, 10).map((event) => (
              <li
                key={event.id}
                data-error={
                  event.type === "provider_error" ||
                  event.type === "reply_dropped"
                }
                data-transcript={
                  event.type === "transcript" ||
                  event.type === "agent_reply"
                }
              >
                <div>
                  <span>{event.type.replaceAll("_", " ")}</span>
                  <time dateTime={event.at}>
                    {new Date(event.at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </time>
                </div>
                <p>{event.message}</p>
              </li>
            ))
          )}
        </ol>
      </aside>
    </DialogContent>
  );
}
