# AI service

Private HTTP process for the first extracted AI workload: advisory barangay geography metadata analysis.

- Start: `npm run start --workspace=@getafe/ai-service`
- Liveness: `GET /health/live`
- Internal endpoint: `POST /internal/geography/analyze`
- Authentication: shared `AI_SERVICE_TOKEN` bearer secret, minimum 32 characters
- Default port: `8081`; the Docker Compose profile exposes it only on the private Compose network
- Data: existing CMS database stores AI settings, usage, and audit records

The API remains the public ingress and performs user authentication, permission checks, input validation, and concurrency limits before forwarding a request. The service accepts only the small feature metadata payload and actor ID/IP needed for audit. It does not receive browser cookies or admin session tokens. Leave `AI_SERVICE_URL` unset to use the in-process adapter during gradual rollout or on Vercel.
