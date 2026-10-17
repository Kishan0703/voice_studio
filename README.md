# Voice Studio

Voice Studio is a strict-TypeScript Next.js workspace for operating inbound and
outbound voice agents.

## Roadmap

- Persistent local operational state at `.voice-studio/operations.json`
- Reconnecting server-sent event stream for agents, calls, metrics, and pipeline records
- Agent creation through a validated server API
- Browser microphone test sessions for STT/LLM/TTS turn evaluation
- Vobiz inbound and outbound call boundary with signed callbacks
- Metrics, hourly volume, live calls, and intent mix derived from recorded events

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
