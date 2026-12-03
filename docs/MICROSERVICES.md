# Service runtime map

## Runtime boundaries

| Runtime | Entry point | Responsibility | Deployment today |
| --- | --- | --- | --- |
| HTTP API | `server.js` (`@getafe/api`) | Authentication, permissions, routes, and application requests | Existing Vercel API function |
| Geography AI process | `services/ai-service/server.js` (`@getafe/ai-service`) | Private geography metadata analysis endpoint | Optional standalone Node process; API uses its in-process implementation by default |
| Integration worker | `server/integration-worker.js` (`@getafe/integration-worker`) | Claims durable integration jobs and talks to external systems | Manually run Node process outside Vercel; Vercel scheduled integration job remains available |
| Managed worker | `server/managed-worker.js` | Email, e-service outbox, notifications, and knowledge indexing jobs | Run as a Node process; scheduled jobs continue through the existing Vercel routes |
| Web apps | `apps/public-web`, `apps/resident-app`, `apps/admin-portal` | Public, resident, and admin browser surfaces | Existing Vercel static build |

The API remains the public ingress. Geography analysis and the integration worker are the first runtime boundaries, but they still reuse server modules and the CMS database. This is an incremental service split, not independent data ownership.

## Run without Docker

Install the root npm workspace once with Node 24 and npm 11:

```sh
npm ci
```

Start the API in one terminal:

```sh
npm run start --workspace=@getafe/api
```

The API runs geography analysis in-process when `AI_SERVICE_URL` is empty, which is the default. To run the optional geography service, set `AI_SERVICE_TOKEN` to a random value of at least 32 characters in both processes, then start it in another terminal:

```sh
npm run start --workspace=@getafe/ai-service
```

Set `AI_SERVICE_URL` in the API environment to `http://127.0.0.1:8081` (or the private URL of the independently hosted process). The AI service listens on port 8081 by default; `AI_SERVICE_PORT` can override it.

Run the integration worker as a separate process when needed:

```sh
npm run start --workspace=@getafe/integration-worker
```

For Vercel, the current Vite/API deployment remains unchanged. It does not start persistent Node workers; use the existing scheduled job routes for scheduled work. A separately hosted AI service can be connected with `AI_SERVICE_URL` and `AI_SERVICE_TOKEN`. Keep that URL private and retain the token check. Vercel Services can provide deployment-local private bindings, but enabling that requires changing the Vercel project's Framework Preset to Services and moving build/runtime configuration under each service. That platform migration has not been applied here.

## Extraction rules for the next domain service

1. Give one business domain a single write owner before routing traffic to a new process.
2. Keep browser traffic behind the API ingress; authenticate and authorize before forwarding a request to an internal service.
3. Use versioned request and response schemas, bounded timeouts, idempotency for writes, and explicit error translation.
4. Move asynchronous cross-domain work through an outbox or durable queue; do not rely on in-process events.
5. Keep migrations owned by the data service. During transition, use an adapter instead of letting two services write the same tables.
6. Add readiness, tracing/request IDs, retry limits, and deployment rollback before moving production traffic.

Potential next extractions are identity/session management, barangay records, and e-services. Move one vertical slice at a time while keeping existing HTTP routes compatible.
