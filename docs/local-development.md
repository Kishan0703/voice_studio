# Local development

## Prerequisites

- Node.js 20+
- npm
- Vobiz, Deepgram, Groq, and Rumik credentials (optional for core dashboard)

## Install and run

```bash
npm install
npm run dev
```

The app uses port 3000 unless it is occupied.

Run the telephony media bridge in a second terminal:

```bash
npm run media:dev
```

It listens on port `3100`, proxies Vobiz HTTPS callbacks to the Next.js app,
and accepts the bidirectional media connection at `/media`. For local carrier
testing, expose port `3100` through an HTTPS/WSS tunnel and point the
`VOICE_STUDIO_*` callback and media variables to that public origin.

## Quality checks

```bash
npm run check
npm audit --omit=dev
```

`npm run check` runs TypeScript, ESLint, and a production build in sequence.

## Environment variables

Create `.env.local` in the repository root. See the [README](../README.md) for
the full list of `VOBIZ_*` and `VOICE_STUDIO_*` variables.
