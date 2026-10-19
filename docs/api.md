# API reference

All API routes live under `src/app/api/`. Responses are JSON unless noted.

## Health

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/api/v1/health` | Liveness and basic status |

## Authentication

| Method | Path | Description |
| ------ | ---- | ----------- |
| POST | `/api/auth/signup` | Create a workspace account |
| POST | `/api/auth/login` | Start a session |
| POST | `/api/auth/logout` | End the current session |
| GET | `/api/auth/session` | Read the current session |

## Providers and credentials

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/api/v1/provider-credentials` | List configured providers (secrets redacted) |
| PUT | `/api/v1/provider-credentials` | Save provider credentials |
| DELETE | `/api/v1/provider-credentials` | Remove provider credentials |

Saved provider secrets use AES-256-GCM encryption and are never returned by the
API.

## Realtime

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/api/v1/realtime/snapshot` | Current `OperationsSnapshot` |
| GET | `/api/v1/realtime/stream` | Server-sent event stream |

## Agents

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/api/v1/agents` | List agents |
| POST | `/api/v1/agents` | Create an agent |
| DELETE | `/api/v1/agents/:id` | Delete an agent |

## Pipelines

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/api/v1/pipelines` | List pipelines |
| POST | `/api/v1/pipelines` | Create a pipeline |
| DELETE | `/api/v1/pipelines/:id` | Delete a pipeline |

## Agent test

| Method | Path | Description |
| ------ | ---- | ----------- |
| POST | `/api/v1/agent-test/turn` | Run a single STT/LLM/TTS turn |
| GET | `/api/v1/agent-test/call` | Read test-call state |
| POST | `/api/v1/agent-test/call` | Start a test call |
| GET | `/api/v1/agent-test/diagnostics` | Read diagnostics |
| POST | `/api/v1/agent-test/diagnostics` | Submit diagnostics |

## Leads

| Method | Path | Description |
| ------ | ---- | ----------- |
| PATCH | `/api/v1/leads/:id/stage` | Move a lead to a new stage |

## Vobiz callbacks

| Method | Path | Description |
| ------ | ---- | ----------- |
| POST | `/api/v1/vobiz/calls` | Ingest call start/hangup (idempotent) |
| GET | `/api/v1/vobiz/numbers` | List configured Vobiz numbers |
| POST | `/api/v1/vobiz/answer` | Inbound answer callback (returns `<Stream>`) |
| POST | `/api/v1/vobiz/hangup` | Hangup callback |
| POST | `/api/v1/vobiz/stream-status` | Stream status callback |

Every Vobiz callback is validated with HMAC-SHA256 V2/V3 signatures.

## Internal

| Method | Path | Description |
| ------ | ---- | ----------- |
| POST | `/api/v1/internal/calls/:id/disposition` | Set call disposition |
