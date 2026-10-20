# Security

## Credentials at rest

Provider credentials saved through **Connections** are encrypted with
AES-256-GCM using `VOICE_STUDIO_CREDENTIALS_SECRET` and are never returned by
the API. The `GET /api/v1/provider-credentials` endpoint redacts secrets.

Environment values remain a local fallback only.

## Callback integrity

Every Vobiz callback is validated with HMAC-SHA256 signatures in V2 and V3
formats. `VOICE_STUDIO_PUBLIC_BASE_URL` is used to validate callback signatures
when the app sits behind a proxy.

## Idempotency

Call start and hangup ingestion is idempotent, so retried callbacks do not
create duplicate records.

## Live dialing gate

Live outbound dialing stays locked until every required callback value exists
and `VOICE_STUDIO_ENABLE_LIVE_DIALING` is explicitly `true`.

## Bridge secret

The media bridge authenticates with `VOICE_STUDIO_BRIDGE_SECRET`, shared
between the Next.js app and the `scripts/voice-media-bridge.ts` process.
