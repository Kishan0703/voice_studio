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
