import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "dotenv";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { z } from "zod";
import {
  operationsSnapshotSchema,
  type AgentTestTurn,
  type VoiceAgent,
} from "../src/domain/voice-studio";
import {
  runAgentTextReply,
  synthesizeTelephonySpeech,
} from "../src/server/agent-test";
import { getEffectiveProviderCredentials } from "../src/server/provider-credentials";

config({ path: ".env.local", quiet: true });

const port = Number.parseInt(process.env["VOICE_MEDIA_BRIDGE_PORT"] ?? "3100", 10);
const nextOrigin = process.env["VOICE_STUDIO_NEXT_ORIGIN"] ?? "http://127.0.0.1:3001";
const inboundEventSchema = z.discriminatedUnion("event", [
  z.object({
    event: z.literal("start"),
    start: z.object({
      callId: z.string(),
      streamId: z.string(),
      mediaFormat: z.object({
        encoding: z.string(),
        sampleRate: z.number(),
      }),
    }),
  }),
  z.object({
    event: z.literal("media"),
    media: z.object({
      payload: z.string(),
    }),
  }),
  z.object({
    event: z.literal("playedStream"),
    name: z.string().optional(),
  }),
  z.object({
    event: z.literal("clearedAudio"),
    streamId: z.string().optional(),
  }),
]);

const fluxTurnInfoSchema = z.object({
  type: z.literal("TurnInfo"),
  event: z.enum([
    "Update",
    "StartOfTurn",
    "EagerEndOfTurn",
    "TurnResumed",
    "EndOfTurn",
  ]),
  transcript: z.string().default(""),
  end_of_turn_confidence: z.number().optional(),
  languages: z.array(z.string()).optional(),
});

interface PreparedRumikSession {
  readonly generation: number;
  readonly socket: Promise<WebSocket | null>;
  readonly cancel: () => void;
}

interface Session {
  readonly socket: WebSocket;
  streamId: string | null;
  callId: string | null;
  readonly expectedCallId: string;
  turnCount: number;
  policyTimeout: NodeJS.Timeout | null;
  sampleRate: number;
  agent: VoiceAgent | null;
  history: AgentTestTurn[];
  processing: boolean;
  pendingTurn: { transcript: string; language: string | null } | null;
  playbackQueued: boolean;
  speechGeneration: number;
  cancelCurrentSpeech: (() => void) | null;
  preparedRumik: PreparedRumikSession | null;
  closed: boolean;
  mediaFrames: number;
  maxEnergy: number;
  fluxSocket: WebSocket | null;
  fluxAudioBuffer: Buffer;
  fluxTurnStartedAt: number | null;
}

function validateMediaAccessToken(token: string | null): string | null {
  const secret =
    process.env["VOICE_STUDIO_MEDIA_TOKEN_SECRET"]?.trim() ??
    getEffectiveProviderCredentials().vobiz?.authToken;
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [callId, expiresAtText, signature] = parts;
  if (!callId || !expiresAtText || !signature) return null;
  const expiresAt = Number(expiresAtText);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
    return null;
  }
  const expected = createHmac("sha256", secret)
    .update(`${callId}.${expiresAtText}`)
    .digest("base64url");
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
    ? callId
    : null;
}

const greetingCache = new Map<string, string>();
type DiagnosticType =
  | "stream_connected"
  | "greeting_queued"
  | "speech_started"
  | "utterance_endpoint"
  | "transcribing"
  | "transcript"
  | "agent_reply"
  | "reply_dropped"
  | "provider_error"
  | "stream_closed";

function recordDiagnostic(
  session: Session,
  type: DiagnosticType,
  message: string,
  details?: Record<string, string | number | boolean>,
) {
  if (!session.callId) return;
  const token = process.env["VOICE_STUDIO_BRIDGE_SECRET"]?.trim();
  if (!token) return;
  void fetch(`${nextOrigin}/api/v1/agent-test/diagnostics`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-voice-studio-bridge-token": token,
    },
    body: JSON.stringify({
      callId: session.callId,
      type,
      message,
      ...(details ? { details } : {}),
    }),
    signal: AbortSignal.timeout(3_000),
  }).catch((error: unknown) => {
    console.error(
      "[diagnostics] event delivery failed:",
      error instanceof Error ? error.message : "unknown error",
    );
  });
}

function rawDataBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data as ArrayBuffer);
}

function requestBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

async function proxyToNext(
  request: IncomingMessage,
  response: ServerResponse,
) {
  const requestPath = new URL(
    request.url ?? "/",
    "http://localhost",
  ).pathname;
  const arrivedThroughPublicTunnel = Boolean(
    request.headers["cf-connecting-ip"] || request.headers["cf-ray"],
  );
  const publicCallbackPaths = new Set([
    "/api/v1/vobiz/answer",
    "/api/v1/vobiz/hangup",
    "/api/v1/vobiz/stream-status",
  ]);
  if (arrivedThroughPublicTunnel && !publicCallbackPaths.has(requestPath)) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }
  const method = request.method ?? "GET";
  const body = method === "GET" || method === "HEAD" ? undefined : await requestBody(request);
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined || name.toLowerCase() === "host") continue;
    headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  const upstream = await fetch(`${nextOrigin}${request.url ?? "/"}`, {
    method,
    headers,
    ...(body
      ? {
          body: body.buffer.slice(
            body.byteOffset,
            body.byteOffset + body.byteLength,
          ) as ArrayBuffer,
        }
      : {}),
    redirect: "manual",
  });
  response.statusCode = upstream.status;
  upstream.headers.forEach((value, name) => response.setHeader(name, value));
  response.end(Buffer.from(await upstream.arrayBuffer()));
}

function pcmEnergy(frame: Buffer): number {
  if (frame.length < 2) return 0;
  let total = 0;
  let samples = 0;
  for (let offset = 0; offset + 1 < frame.length; offset += 2) {
    const sample = frame.readInt16LE(offset) / 32_768;
    total += sample * sample;
    samples += 1;
  }
  return samples === 0 ? 0 : Math.sqrt(total / samples);
}

function networkToWavePcm(frames: readonly Buffer[]): Buffer {
  return Buffer.concat(frames);
}

function stripWaveHeader(audio: Buffer): Buffer {
  if (audio.subarray(0, 4).toString("ascii") !== "RIFF") return audio;
  let offset = 12;
  while (offset + 8 <= audio.length) {
    const chunk = audio.subarray(offset, offset + 4).toString("ascii");
    const length = audio.readUInt32LE(offset + 4);
    if (chunk === "data") return audio.subarray(offset + 8, offset + 8 + length);
    offset += 8 + length + (length % 2);
  }
  return audio;
}

function send(session: Session, payload: unknown) {
  if (
    !session.closed &&
    session.socket.readyState === WebSocket.OPEN
  ) {
    session.socket.send(JSON.stringify(payload));
  }
}

function clearPlayback(session: Session) {
  if (!session.streamId || !session.playbackQueued) return;
  send(session, { event: "clearAudio", streamId: session.streamId });
  session.playbackQueued = false;
}

function playAudio(session: Session, rawAudioBase64: string, name: string) {
  if (!session.streamId) return;
  const raw = stripWaveHeader(Buffer.from(rawAudioBase64, "base64"));
  const bytesPer20Ms = Math.round((session.sampleRate * 2) / 50);
  for (let offset = 0; offset < raw.length; offset += bytesPer20Ms) {
    send(session, {
      event: "playAudio",
      media: {
        contentType: "audio/x-l16",
        sampleRate: session.sampleRate,
        payload: raw.subarray(offset, offset + bytesPer20Ms).toString("base64"),
      },
    });
  }
  send(session, {
    event: "checkpoint",
    streamId: session.streamId,
    name,
  });
  session.playbackQueued = true;
  console.log(
    `[media] ${session.callId ?? "unknown"} queued ${name} (${raw.length} PCM bytes at ${session.sampleRate} Hz)`,
  );
  if (name === "greeting") {
    recordDiagnostic(session, "greeting_queued", "Greeting audio queued", {
      pcmBytes: raw.length,
      sampleRate: session.sampleRate,
    });
  }
}

function resampleLittleEndianPcm(
  pcm: Buffer,
  sourceRate: number,
  targetRate: number,
): Buffer {
  if (sourceRate === targetRate) return Buffer.from(pcm);
  const sourceSamples = Math.floor(pcm.length / 2);
  const targetSamples = Math.max(
    1,
    Math.floor((sourceSamples * targetRate) / sourceRate),
  );
  const output = Buffer.allocUnsafe(targetSamples * 2);
  const ratio = sourceRate / targetRate;
  for (let index = 0; index < targetSamples; index += 1) {
    const position = index * ratio;
    const lowerIndex = Math.min(sourceSamples - 1, Math.floor(position));
    const upperIndex = Math.min(sourceSamples - 1, lowerIndex + 1);
    const fraction = position - lowerIndex;
    const lower = pcm.readInt16LE(lowerIndex * 2);
    const upper = pcm.readInt16LE(upperIndex * 2);
    const sample = Math.round(lower + (upper - lower) * fraction);
    output.writeInt16LE(Math.max(-32_768, Math.min(32_767, sample)), index * 2);
  }
  return output;
}

function sendPcmFrame(session: Session, pcm: Buffer) {
  send(session, {
    event: "playAudio",
    media: {
      contentType: "audio/x-l16",
      sampleRate: session.sampleRate,
      payload: pcm.toString("base64"),
    },
  });
}

async function openRumikSocket(
  apiKey: string,
  setupText: string,
): Promise<WebSocket> {
  const connectResponse = await fetch(
    "https://silk-api.rumik.ai/v1/tts/ws-connect",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: "muga", text: setupText }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!connectResponse.ok) {
    throw new Error(`Rumik stream setup returned ${connectResponse.status}`);
  }
  const connection = z
    .object({ ws_url: z.string().url(), token: z.string().min(1) })
    .parse(await connectResponse.json());
  const url = new URL(connection.ws_url);
  url.searchParams.set("token", connection.token);
  const socket = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.close();
      reject(new Error("Rumik streaming connection timed out."));
    }, 8_000);
    socket.once("open", () => {
      clearTimeout(timeout);
      resolve();
    });
    socket.once("error", () => {
      clearTimeout(timeout);
      reject(new Error("Rumik streaming connection failed."));
    });
  });
  return socket;
}

function prepareRumikForTurn(session: Session) {
  const apiKey = getEffectiveProviderCredentials().rumik?.apiKey;
  if (!apiKey) return;
  session.preparedRumik?.cancel();
  const generation = session.speechGeneration;
  let cancelled = false;
  let openedSocket: WebSocket | null = null;
  const prepared: PreparedRumikSession = {
    generation,
    socket: openRumikSocket(apiKey, "[neutral] Ready.")
      .then((socket) => {
        openedSocket = socket;
        if (cancelled || generation !== session.speechGeneration) {
          socket.close();
          return null;
        }
        return socket;
      })
      .catch(() => null),
    cancel: () => {
      cancelled = true;
      openedSocket?.close();
    },
  };
  session.preparedRumik = prepared;
}

async function streamRumikSpeech(
  session: Session,
  text: string,
  name: string,
): Promise<void> {
  if (session.closed) {
    throw new Error("Call ended before reply audio could be generated.");
  }
  const apiKey = getEffectiveProviderCredentials().rumik?.apiKey;
  const generation = session.speechGeneration;
  if (!apiKey || !session.streamId) {
    const audio = await synthesizeTelephonySpeech(text);
    playAudio(session, audio, name);
    return;
  }

  const prepared =
    session.preparedRumik?.generation === generation
      ? session.preparedRumik
      : null;
  if (prepared) session.cancelCurrentSpeech = prepared.cancel;
  let rumik = prepared ? await prepared.socket : null;
  if (session.preparedRumik === prepared) session.preparedRumik = null;
  if (session.cancelCurrentSpeech === prepared?.cancel) {
    session.cancelCurrentSpeech = null;
  }
  if (generation !== session.speechGeneration) {
    rumik?.close();
    return;
  }
  rumik ??= await openRumikSocket(apiKey, `[happy] ${text}`);

  await new Promise<void>((resolve, reject) => {
    let pending = Buffer.alloc(0);
    let sourceCarry = Buffer.alloc(0);
    let sentBytes = 0;
    let settled = false;
    let firstAudioTimeout: ReturnType<typeof setTimeout> | null = null;
    let overallTimeout: ReturnType<typeof setTimeout> | null = null;
    const clearTimers = () => {
      if (firstAudioTimeout) clearTimeout(firstAudioTimeout);
      if (overallTimeout) clearTimeout(overallTimeout);
      firstAudioTimeout = null;
      overallTimeout = null;
    };
    const releaseCancellation = () => {
      if (session.cancelCurrentSpeech === cancelSpeech) {
        session.cancelCurrentSpeech = null;
      }
    };
    const cancelSpeech = () => {
      if (settled) return;
      settled = true;
      clearTimers();
      releaseCancellation();
      rumik.close();
      resolve();
    };
    session.cancelCurrentSpeech = cancelSpeech;

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimers();
      releaseCancellation();
      rumik.close();
      reject(error);
    };

    const finish = () => {
      if (settled) return;
      if (generation !== session.speechGeneration) {
        settled = true;
        rumik.close();
        resolve();
        return;
      }
      if (session.closed) {
        fail(new Error("Call ended before reply audio could be played."));
        return;
      }
      settled = true;
      clearTimers();
      releaseCancellation();
      if (pending.length > 0) {
        sendPcmFrame(session, pending);
        sentBytes += pending.length;
      }
      send(session, {
        event: "checkpoint",
        streamId: session.streamId,
        name,
      });
      session.playbackQueued = true;
      console.log(
        `[media] ${session.callId ?? "unknown"} streamed ${name} (${sentBytes} PCM bytes at ${session.sampleRate} Hz)`,
      );
      if (name === "greeting") {
        recordDiagnostic(session, "greeting_queued", "Greeting audio streamed", {
          pcmBytes: sentBytes,
          sampleRate: session.sampleRate,
        });
      }
      rumik.close();
      resolve();
    };

    overallTimeout = setTimeout(
      () => fail(new Error("Rumik streaming timed out.")),
      30_000,
    );
    rumik.send(
      JSON.stringify({
        text: `[happy] ${text}`,
        temperature: 0.5,
        top_p: 0.92,
      }),
    );
    firstAudioTimeout = setTimeout(
      () => fail(new Error("Rumik did not start streaming in time.")),
      5_000,
    );
    rumik.on("message", (data, isBinary) => {
      if (isBinary) {
        if (generation !== session.speechGeneration) return;
        if (firstAudioTimeout) clearTimeout(firstAudioTimeout);
        firstAudioTimeout = null;
        const incoming = Buffer.concat([sourceCarry, rawDataBuffer(data)]);
        const evenLength = incoming.length - (incoming.length % 2);
        sourceCarry = incoming.subarray(evenLength);
        const converted = resampleLittleEndianPcm(
          incoming.subarray(0, evenLength),
          24_000,
          session.sampleRate,
        );
        pending = Buffer.concat([pending, converted]);
        const frameBytes = Math.round((session.sampleRate * 2) / 50);
        while (pending.length >= frameBytes) {
          sendPcmFrame(session, pending.subarray(0, frameBytes));
          sentBytes += frameBytes;
          pending = pending.subarray(frameBytes);
        }
        return;
      }

      const message: unknown = JSON.parse(data.toString());
      const status = z
        .object({
          type: z.string().optional(),
          error: z.string().optional(),
          queue_depth: z.number().int().nonnegative().optional(),
        })
        .safeParse(message);
      if (!status.success) return;
      if (status.data.error) {
        fail(new Error(status.data.error));
      } else if (status.data.type === "done") {
        finish();
      }
    });
    rumik.on("error", () => {
      fail(new Error("Rumik streaming connection failed."));
    });
    rumik.on("close", () => {
      if (!settled) finish();
    });
  });
}

async function resolveAgent(callId: string): Promise<VoiceAgent | null> {
  const bridgeToken = process.env["VOICE_STUDIO_BRIDGE_SECRET"]?.trim();
  const response = await fetch(`${nextOrigin}/api/v1/realtime/snapshot`, {
    ...(bridgeToken
      ? { headers: { "x-voice-studio-bridge-token": bridgeToken } }
      : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) return null;
  const payload: unknown = await response.json();
  const snapshot = operationsSnapshotSchema.safeParse(
    (payload as { readonly data?: unknown }).data,
  );
  if (!snapshot.success) return null;
  const call = snapshot.data.calls.find(
    (item) => item.providerCallId === callId,
  );
  if (!call?.agentId) return null;
  const agent = snapshot.data.agents.find((item) => item.id === call.agentId);
  if (!agent || agent.status === "paused") return null;
  if (agent.direction !== "both" && agent.direction !== call.direction) {
    return null;
  }
  return agent;
}

async function greet(session: Session) {
  if (!session.agent) return;
  const greeting = session.agent.policy.discloseAi
    ? `Hello, you have reached ${session.agent.name}. I am an AI voice assistant. How may I help you today?`
    : `Hello, you have reached ${session.agent.name}. How may I help you today?`;
  const cached = greetingCache.get(greeting);
  if (cached) {
    playAudio(session, cached, "greeting");
    return;
  }
  await streamRumikSpeech(session, greeting, "greeting");
}

async function warmGreeting() {
  try {
    const bridgeToken = process.env["VOICE_STUDIO_BRIDGE_SECRET"]?.trim();
    const response = await fetch(`${nextOrigin}/api/v1/realtime/snapshot`, {
      ...(bridgeToken
        ? { headers: { "x-voice-studio-bridge-token": bridgeToken } }
        : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    const payload: unknown = await response.json();
    const snapshot = operationsSnapshotSchema.safeParse(
      (payload as { readonly data?: unknown }).data,
    );
    const agent = snapshot.success ? snapshot.data.agents[0] : undefined;
    if (!agent) return;
    const greeting = agent.policy.discloseAi
      ? `Hello, you have reached ${agent.name}. I am an AI voice assistant. How may I help you today?`
      : `Hello, you have reached ${agent.name}. How may I help you today?`;
    const audio = await synthesizeTelephonySpeech(greeting);
    greetingCache.set(greeting, audio);
    console.log(`[bridge] warmed greeting for ${agent.name}`);
  } catch (error: unknown) {
    console.error(
      "[bridge] greeting warmup failed:",
      error instanceof Error ? error.message : "unknown error",
    );
  }
}

async function processFluxTurn(
  session: Session,
  turn: { transcript: string; language: string | null },
) {
  if (!session.agent || session.processing) {
    session.pendingTurn = turn;
    return;
  }
  if (session.turnCount >= session.agent.policy.maxTurns) {
    session.processing = true;
    try {
      await streamRumikSpeech(
        session,
        "We have reached the end of this call. I will make sure your message is available for follow-up. Thank you.",
        "policy-limit",
      );
    } finally {
      session.socket.close(1000, "Conversation turn limit reached");
      session.processing = false;
    }
    return;
  }
  session.turnCount += 1;
  session.processing = true;
  try {
    recordDiagnostic(session, "transcript", turn.transcript, {
      language: turn.language ?? "unknown",
      engine: "deepgram-flux",
    });
    const result = await runAgentTextReply({
      agent: session.agent,
      transcript: turn.transcript,
      detectedLanguage: turn.language,
      history: session.history,
    });
    if (result.disposition && session.callId) {
      const bridgeToken = process.env["VOICE_STUDIO_BRIDGE_SECRET"]?.trim();
      if (bridgeToken) {
        void fetch(
          `${nextOrigin}/api/v1/internal/calls/${encodeURIComponent(session.callId)}/disposition`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-voice-studio-bridge-token": bridgeToken,
            },
            body: JSON.stringify(result.disposition),
            signal: AbortSignal.timeout(3_000),
          },
        ).catch(() => undefined);
      }
    }
    if (session.closed) {
      recordDiagnostic(
        session,
        "reply_dropped",
        "The call ended before the generated reply could be played",
        {
          model: result.model,
          totalMs: result.latency.totalMs,
        },
      );
      return;
    }
    const newTurns: AgentTestTurn[] = [
      { role: "user", content: result.transcript },
      { role: "assistant", content: result.reply },
    ];
    session.history = [
      ...session.history,
      ...newTurns,
    ].slice(-12);
    const replyName = `reply-${session.history.length}`;
    try {
      await streamRumikSpeech(session, result.reply, replyName);
    } catch (streamError: unknown) {
      if (session.closed) throw streamError;
      recordDiagnostic(
        session,
        "provider_error",
        "Rumik stream was unavailable; using direct Rumik synthesis",
      );
      const fallbackAudio = await synthesizeTelephonySpeech(result.reply);
      if (!session.closed) playAudio(session, fallbackAudio, replyName);
    }
    recordDiagnostic(session, "agent_reply", result.reply, {
      model: result.model,
      llmMs: result.latency.llmMs,
    });
    console.log(
      `[media] ${session.callId ?? "unknown"} turn completed in ${result.detectedLanguage ?? "unknown"}`,
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Unknown media processing error";
    recordDiagnostic(session, "provider_error", message);
    console.error(
      `[media] ${session.callId ?? "unknown"} turn failed:`,
      message,
    );
    if (session.closed) return;
    try {
      await streamRumikSpeech(
        session,
        "I am sorry, I could not hear that clearly. Could you please repeat?",
        "recovery",
      );
    } catch (recoveryError: unknown) {
      console.error(
        `[media] ${session.callId ?? "unknown"} recovery failed:`,
        recoveryError instanceof Error
          ? recoveryError.message
          : "unknown error",
      );
    }
  } finally {
    session.processing = false;
    const pending = session.pendingTurn;
    session.pendingTurn = null;
    if (pending && !session.closed) void processFluxTurn(session, pending);
  }
}

function flushFluxAudio(session: Session, includePartial = false) {
  if (session.fluxSocket?.readyState !== WebSocket.OPEN) return;
  const chunkBytes = Math.max(2, Math.round(session.sampleRate * 2 * 0.08));
  while (
    session.fluxAudioBuffer.length >= chunkBytes ||
    (includePartial && session.fluxAudioBuffer.length > 0)
  ) {
    const length = Math.min(chunkBytes, session.fluxAudioBuffer.length);
    session.fluxSocket.send(session.fluxAudioBuffer.subarray(0, length));
    session.fluxAudioBuffer = session.fluxAudioBuffer.subarray(length);
  }
}

function connectFlux(session: Session) {
  const apiKey = getEffectiveProviderCredentials().deepgram?.apiKey;
  if (!apiKey) {
    recordDiagnostic(session, "provider_error", "DEEPGRAM_API_KEY is missing");
    return;
  }
  const url = new URL("wss://api.deepgram.com/v2/listen");
  url.searchParams.set(
    "model",
    process.env["DEEPGRAM_FLUX_MODEL"]?.trim() || "flux-general-multi",
  );
  url.searchParams.set("encoding", "linear16");
  url.searchParams.set("sample_rate", String(session.sampleRate));
  url.searchParams.set("eot_threshold", "0.85");
  url.searchParams.set("eot_timeout_ms", "3000");
  url.searchParams.append("language_hint", "en");
  url.searchParams.append("language_hint", "hi");

  const flux = new WebSocket(url, {
    headers: { Authorization: `Token ${apiKey}` },
  });
  session.fluxSocket = flux;
  flux.on("open", () => {
    console.log(
      `[media] ${session.callId ?? "unknown"} Deepgram Flux connected`,
    );
    flushFluxAudio(session);
  });
  flux.on("message", (data) => {
    let payload: unknown;
    try {
      payload = JSON.parse(rawDataBuffer(data).toString());
    } catch {
      return;
    }
    const message = fluxTurnInfoSchema.safeParse(payload);
    if (!message.success) return;
    const transcript = message.data.transcript.trim();
    if (message.data.event !== "Update") {
      console.log(
        `[media] ${session.callId ?? "unknown"} Flux ${message.data.event}${transcript ? `: ${transcript}` : ""}`,
      );
    }
    if (message.data.event === "StartOfTurn") {
      session.fluxTurnStartedAt = Date.now();
      session.cancelCurrentSpeech?.();
      session.cancelCurrentSpeech = null;
      session.preparedRumik?.cancel();
      session.preparedRumik = null;
      session.speechGeneration += 1;
      prepareRumikForTurn(session);
      clearPlayback(session);
      recordDiagnostic(session, "speech_started", "Caller speech detected", {
        engine: "deepgram-flux",
      });
      recordDiagnostic(
        session,
        "transcribing",
        "Deepgram Flux is streaming the caller turn",
      );
      return;
    }
    if (message.data.event !== "EndOfTurn" || !transcript) return;
    const turnMs = session.fluxTurnStartedAt
      ? Date.now() - session.fluxTurnStartedAt
      : 0;
    session.fluxTurnStartedAt = null;
    recordDiagnostic(
      session,
      "utterance_endpoint",
      "Deepgram Flux detected end of turn",
      {
        turnMs,
        confidence: message.data.end_of_turn_confidence ?? 0,
      },
    );
    if (!/[\p{L}\p{N}]/u.test(transcript)) {
      console.log(
        `[media] ${session.callId ?? "unknown"} ignored punctuation-only Flux turn`,
      );
      return;
    }
    void processFluxTurn(session, {
      transcript,
      language: message.data.languages?.[0] ?? null,
    });
  });
  flux.on("error", () => {
    recordDiagnostic(
      session,
      "provider_error",
      "Deepgram Flux streaming connection failed",
    );
  });
  flux.on("close", (code, reason) => {
    session.fluxSocket = null;
    if (!session.closed) {
      const detail = reason.toString() || `code ${code}`;
      recordDiagnostic(
        session,
        "provider_error",
        `Deepgram Flux stream closed: ${detail}`,
      );
    }
  });
}

function receiveMedia(session: Session, frame: Buffer) {
  session.mediaFrames += 1;
  session.maxEnergy = Math.max(session.maxEnergy, pcmEnergy(frame));
  session.fluxAudioBuffer = Buffer.concat([
    session.fluxAudioBuffer,
    networkToWavePcm([frame]),
  ]);
  const maxBufferedBytes = session.sampleRate * 2 * 5;
  if (
    session.fluxSocket?.readyState !== WebSocket.OPEN &&
    session.fluxAudioBuffer.length > maxBufferedBytes
  ) {
    session.fluxAudioBuffer =
      session.fluxAudioBuffer.subarray(-maxBufferedBytes);
  }
  flushFluxAudio(session);
}

function handleMessage(session: Session, data: RawData) {
  const payload: unknown = JSON.parse(rawDataBuffer(data).toString());
  const event = inboundEventSchema.safeParse(payload);
  if (!event.success) return;

  if (event.data.event === "start") {
    if (event.data.start.callId !== session.expectedCallId) {
      session.socket.close(1008, "Call identifier did not match media token");
      return;
    }
    session.streamId = event.data.start.streamId;
    session.callId = event.data.start.callId;
    session.sampleRate = event.data.start.mediaFormat.sampleRate;
    connectFlux(session);
    void resolveAgent(session.callId)
      .then((agent) => {
        session.agent = agent;
        if (!agent) {
          session.socket.close(1008, "No eligible agent was assigned");
          return;
        }
        session.policyTimeout = setTimeout(
          () => {
            recordDiagnostic(
              session,
              "stream_closed",
              "Call ended at the configured maximum duration",
            );
            session.socket.close(1000, "Maximum call duration reached");
          },
          agent.policy.maxCallMinutes * 60_000,
        );
        const pending = session.pendingTurn;
        session.pendingTurn = null;
        if (pending) void processFluxTurn(session, pending);
        return greet(session);
      })
      .catch((error: unknown) => {
        console.error(
          `[media] ${session.callId} greeting failed:`,
          error instanceof Error ? error.message : "unknown error",
        );
      });
    console.log(`[media] ${session.callId} stream connected`);
    recordDiagnostic(session, "stream_connected", "Vobiz media stream connected", {
      sampleRate: session.sampleRate,
      encoding: event.data.start.mediaFormat.encoding,
    });
    return;
  }

  if (event.data.event === "media") {
    receiveMedia(session, Buffer.from(event.data.media.payload, "base64"));
    return;
  }

  if (event.data.event === "playedStream") {
    session.playbackQueued = false;
  }
}

const server = createServer((request, response) => {
  if (request.url === "/bridge-health") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ status: "ok", service: "voice-media-bridge" }));
    return;
  }
  void proxyToNext(request, response).catch((error: unknown) => {
    console.error(
      "[proxy] request failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    if (!response.headersSent) response.writeHead(502);
    response.end("Bad gateway");
  });
});

const webSockets = new WebSocketServer({ noServer: true });
server.on("upgrade", (request, socket, head) => {
  const requestUrl = new URL(request.url ?? "/", "http://localhost");
  if (
    requestUrl.pathname !== "/media" ||
    !validateMediaAccessToken(requestUrl.searchParams.get("access"))
  ) {
    socket.destroy();
    return;
  }
  webSockets.handleUpgrade(request, socket, head, (webSocket) => {
    webSockets.emit("connection", webSocket, request);
  });
});

webSockets.on("connection", (socket, request) => {
  const requestUrl = new URL(request.url ?? "/", "http://localhost");
  const expectedCallId = validateMediaAccessToken(
    requestUrl.searchParams.get("access"),
  );
  if (!expectedCallId) {
    socket.close(1008, "Invalid media token");
    return;
  }
  const session: Session = {
    socket,
    streamId: null,
    callId: null,
    expectedCallId,
    turnCount: 0,
    policyTimeout: null,
    sampleRate: 16_000,
    agent: null,
    history: [],
    processing: false,
    pendingTurn: null,
    playbackQueued: false,
    speechGeneration: 0,
    cancelCurrentSpeech: null,
    preparedRumik: null,
    closed: false,
    mediaFrames: 0,
    maxEnergy: 0,
    fluxSocket: null,
    fluxAudioBuffer: Buffer.alloc(0),
    fluxTurnStartedAt: null,
  };
  socket.on("message", (data) => {
    try {
      handleMessage(session, data);
    } catch (error: unknown) {
      console.error(
        "[media] invalid frame:",
        error instanceof Error ? error.message : "unknown error",
      );
    }
  });
  socket.on("close", () => {
    session.closed = true;
    if (session.policyTimeout) clearTimeout(session.policyTimeout);
    session.cancelCurrentSpeech?.();
    session.preparedRumik?.cancel();
    flushFluxAudio(session, true);
    if (session.fluxSocket?.readyState === WebSocket.OPEN) {
      session.fluxSocket.send(JSON.stringify({ type: "CloseStream" }));
    } else {
      session.fluxSocket?.close();
    }
    recordDiagnostic(session, "stream_closed", "Vobiz media stream closed", {
      frames: session.mediaFrames,
      maxEnergy: Number(session.maxEnergy.toFixed(4)),
    });
    console.log(
      `[media] ${session.callId ?? "unknown"} stream closed (${session.mediaFrames} frames, max energy ${session.maxEnergy.toFixed(4)})`,
    );
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[bridge] listening on http://127.0.0.1:${port}`);
  void warmGreeting();
});
