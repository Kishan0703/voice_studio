# Architecture

Voice Studio is a single Next.js application with one production voice path.
Workspace owners bring their own Vobiz, Deepgram, and Rumik credentials from
**Connections**; there is no user-facing runtime or model catalog.

## Components

### Operations store

The system of record is a local JSON store at `.voice-studio/operations.json`.
It holds agents, calls, metrics, and pipeline records. Every mutation writes a
new snapshot atomically, and a reconnecting server-sent event stream broadcasts
the updated snapshot to every open dashboard.

### Realtime stream

`GET /api/v1/realtime/stream` opens a server-sent event connection. Clients
receive a full `OperationsSnapshot` on connect and incremental events as
telephony callbacks, agent changes, or metric updates occur.

### Vobiz telephony boundary

Inbound and outbound calls enter through signed Vobiz callbacks:

- `POST /api/v1/vobiz/answer` — inbound answer callback, returns a
  bidirectional `<Stream>` for the WSS media service.
- `POST /api/v1/vobiz/hangup` — hangup callback, ingested idempotently.
- `POST /api/v1/vobiz/stream-status` — stream status callback.

Every callback is validated with HMAC-SHA256 V2/V3 signatures.

### Media bridge

The WebSocket media service is intentionally a separate process because
Next.js route handlers are not a durable WebSocket audio runtime. It handles
Vobiz bidirectional L16 audio, adaptive silence plus forced endpointing, reply
playback, checkpoints, and interruption clearing.

```mermaid
flowchart LR
  V["Vobiz WSS"] <--> B["Media bridge :3100"]
  B --> T["Deepgram realtime transcription"]
  T --> E["Conversation engine"]
  E --> R["Rumik streaming voice"]
  R --> B
```

The bridge listens on port `3100`, proxies Vobiz HTTPS callbacks to the
Next.js app, and accepts the bidirectional media connection at `/media`. Its
WebSocket protocol implements the Vobiz commands:

- `start` — begin a media session for a call
- `media` — bidirectional L16 audio frames
- `playAudio` — play a reply back into the call
- `checkpoint` — mark a turn boundary
- `clearAudio` — clear queued audio after an interruption

For local carrier testing, expose port `3100` through an HTTPS/WSS tunnel and
point the `VOICE_STUDIO_*` callback and media variables to that public origin.

### Conversation engine

Per-call traces capture stream state, detected speech, endpoint reason,
Deepgram Flux transcript, Groq model reply, provider timing, and failures.

## Data flow

1. A caller dials a Vobiz number routed to the application's Answer URL.
2. Vobiz posts the signed answer callback to `VOICE_STUDIO_ANSWER_URL`.
3. The media bridge upgrades the call to a bidirectional audio stream.
4. Deepgram transcribes speech; the conversation engine produces replies via
   Groq and streams them back through Rumik.
5. Call start, hangup, and metrics events are written to the operations store.
6. Connected dashboards receive the updated snapshot over SSE.
