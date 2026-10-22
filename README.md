# Voice Studio

Voice Studio is a strict-TypeScript Next.js workspace for operating inbound and
outbound voice agents. It starts with no seeded records: agents are saved
through the API, calls come from Vobiz, and every open dashboard receives
operational changes through server-sent events.

## Contents

- [Status](#status)
- [Architecture](#architecture)
- [What is live](#what-is-live)
- [Run locally](#run-locally)
- [Vobiz setup](#vobiz-setup)
- [API surface](#api-surface)
- [Security](#security)
- [Deployment boundary](#deployment-boundary)
- [Contributing](#contributing)
- [Docs](docs)

## Status

- [x] Persistent local operational state at `.voice-studio/operations.json`
- [x] Reconnecting server-sent event stream for agents, calls, metrics, and pipeline records
- [x] Agent creation through a validated server API
- [x] Browser microphone test sessions for STT/LLM/TTS turn evaluation
- [x] Vobiz inbound and outbound call boundary with signed callbacks
- [x] Metrics, hourly volume, live calls, and intent mix derived from recorded events

## Architecture

```mermaid
flowchart LR
  V["Vobiz telephony"] --> A["Signed answer / hangup callbacks"]
  A --> O["Operations store"]
  O --> S["Realtime SSE stream"]
  S --> D["Voice Studio dashboard"]
  V <--> W["Bidirectional WSS audio service"]
  W --> T["Deepgram realtime transcription"]
  T --> L["Voice Studio conversation engine"]
  L --> R["Rumik streaming voice"]
```

## What is live

- Persistent local operational state at `.voice-studio/operations.json`
- Reconnecting server-sent event stream for agents, calls, metrics, and pipeline records
- Agent creation through a validated server API
- Browser microphone test sessions using Groq Whisper Large V3 Turbo for
  transcription, Groq GPT-OSS 20B for replies, and Rumik Silk Muga for speech
- Per-turn STT, LLM, TTS, and total latency measured from real provider calls
- A live per-call trace showing stream state, detected speech, endpoint reason,
  Deepgram Flux transcript, Groq model reply, provider timing, and failures
- Honest empty and configuration states when no records or provider credentials
  exist

See [docs/architecture.md](docs/architecture.md) for a detailed breakdown of
the operations store, realtime stream, Vobiz boundary, and media bridge.

## Run locally

```bash
npm install
npm run dev
```

Run the media bridge in a second terminal:

```bash
npm run media:dev
```

Quality checks:

```bash
npm run check
npm audit --omit=dev
```

See [docs/local-development.md](docs/local-development.md) for the full setup.

## Vobiz setup

Create `.env.local` and configure:

```bash
VOBIZ_AUTH_ID=
VOBIZ_AUTH_TOKEN=
VOBIZ_CALL_ENDPOINT=https://api.vobiz.ai/api/v1/Account/YOUR_AUTH_ID/Call/
VOBIZ_APPLICATION_ID=
VOICE_STUDIO_PUBLIC_BASE_URL=https://voice.example.com
VOICE_STUDIO_ANSWER_URL=https://voice.example.com/api/v1/vobiz/answer
VOICE_STUDIO_HANGUP_URL=https://voice.example.com/api/v1/vobiz/hangup
VOICE_STUDIO_STREAM_STATUS_URL=https://voice.example.com/api/v1/vobiz/stream-status
VOICE_STUDIO_MEDIA_STREAM_URL=wss://voice.example.com/media
VOICE_STUDIO_BRIDGE_SECRET=
VOICE_STUDIO_CREDENTIALS_SECRET=
VOICE_STUDIO_MAX_UTTERANCE_MS=6000
VOICE_STUDIO_SILENCE_ENDPOINT_MS=650
VOICE_STUDIO_ENABLE_LIVE_DIALING=true
```

`VOICE_STUDIO_PUBLIC_BASE_URL` must match the public HTTPS origin Vobiz calls.
It is used when validating callback signatures behind a proxy.
`VOICE_STUDIO_MEDIA_STREAM_URL` must be a production `wss://` endpoint that
implements Vobiz `start`, `media`, `playAudio`, `checkpoint`, `clearAudio`, and
socket-close handling.

For the direct WebSocket architecture, attach the Vobiz number to an enabled
XML application (or mark that application as the default number app). Its
Answer URL must be `VOICE_STUDIO_ANSWER_URL`. A SIP trunk is only needed when a
separate SIP media server, PBX, or hosted voice platform is the call endpoint.

## API surface

- `GET /api/v1/health`
- `GET|PUT|DELETE /api/v1/provider-credentials`
- `GET /api/v1/realtime/snapshot`
- `GET /api/v1/realtime/stream`
- `GET|POST /api/v1/agents`
- `DELETE /api/v1/agents/:id`
- `POST /api/v1/agent-test/turn`
- `GET|POST /api/v1/agent-test/call`
- `GET|POST /api/v1/agent-test/diagnostics`
- `PATCH /api/v1/leads/:id/stage`
- `POST /api/v1/vobiz/calls`
- `GET /api/v1/vobiz/numbers`
- `POST /api/v1/vobiz/answer`
- `POST /api/v1/vobiz/hangup`
- `POST /api/v1/vobiz/stream-status`

See [docs/api.md](docs/api.md) for the full reference with descriptions.

## Security

Vobiz, Deepgram, and Rumik credentials are normally entered from the
**Connections** screen. Saved provider secrets use AES-256-GCM encryption and
are never returned by the API. Every Vobiz callback is validated with
HMAC-SHA256 V2/V3 signatures, and call ingestion is idempotent. Live outbound
dialing stays locked until all required callback values exist and
`VOICE_STUDIO_ENABLE_LIVE_DIALING` is explicitly `true`.

See [docs/security.md](docs/security.md) for details.

## Deployment boundary

The included JSON state store is durable for a single long-running application
instance and ideal for local testing or one-node deployment. Before horizontal
scaling, replace it with Postgres plus Redis/pub-sub while keeping the same
`OperationsSnapshot` and event-stream contract.

See [docs/deployment.md](docs/deployment.md) for the full deployment guide.

## Contributing

Pull requests are welcome. See [docs/contributing.md](docs/contributing.md) for
setup, code style, and commit conventions.
