# Deployment

## Single instance

The included JSON state store is durable for a single long-running application
instance and is ideal for local testing or one-node deployment.

```bash
npm run build
npm run start
```

Run the media bridge as a separate long-lived process:

```bash
npm run media:dev
```

The WSS media service is intentionally a separate process because Next.js route
handlers are not a durable WebSocket audio runtime.

## Public endpoints

Deploy behind an HTTPS/WSS-terminating proxy. The following must be reachable
from Vobiz:

- `VOICE_STUDIO_ANSWER_URL`
- `VOICE_STUDIO_HANGUP_URL`
- `VOICE_STUDIO_STREAM_STATUS_URL`
- `VOICE_STUDIO_MEDIA_STREAM_URL` (WSS)

`VOICE_STUDIO_PUBLIC_BASE_URL` must match the public HTTPS origin Vobiz calls.

## Horizontal scaling

Before scaling horizontally, replace the JSON store with Postgres plus
Redis/pub-sub while keeping the same `OperationsSnapshot` and event-stream
contract.
