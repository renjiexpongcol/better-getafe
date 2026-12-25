# Multi-provider AI Management

AI Management (Admin → AI Management) can run the portal's AI modules on **OpenAI**, **Anthropic (Claude)** or the **Vercel AI Gateway**. It extends the original OpenAI-only design: the same global switch, modules, usage table and audit log are used. No second AI system was created.

## Architecture

| Layer | File | Responsibility |
|---|---|---|
| Provider registry and adapters | `server/src/services/aiProviders.js` | Key lookup and masking, error normalization, model discovery, credential checks, and `generate`/`stream` for each provider |
| Execution service | `server/src/services/aiExecution.js` | Route resolution (global switch → module → provider → model), monthly limits, the optional fallback, usage recording, cost estimates and provider health |
| Management | `server/src/services/aiManagement.js` | Overview, settings, module settings, provider actions, usage analytics, CMS content, geographic analysis |
| Routes | `server/src/services/aiRoutes.js` (+ `apiEndpointPolicies.js`) | Admin API with RBAC, CSRF and throttling |
| UI | `src/components/AdminAiManagement.jsx`, `src/components/AiProviderPanel.jsx` | Provider cards, module settings, usage analytics |

Every module goes through `runAi` or `streamAi`. This covers the resident assistant, smart search, CMS content, writing assistance, translation and barangay geographic analysis. To add a provider:

1. Add an entry to `PROVIDERS`.
2. Add the adapter branches in `listModels`, `verifyCredential`, `generate` and `stream`.
3. Allow its key in the `ai_providers.provider_key` check, if needed.

### How a module picks its provider and model

1. **Global switch.** If AI is disabled, every request returns 403 and nothing reaches a provider.
2. **Module switch.** If the module is disabled, its requests return 403.
3. **Provider:** the module's assigned provider, otherwise the **default provider**, otherwise OpenAI.
4. **Provider check.** The provider must be enabled and have a key. Otherwise the request fails with a clear 503; it never switches to another provider.
5. **Model:** the module model, then the provider's default model, then the global default model (default provider only).
6. **Limits.** These are checked in order:
   - the module's monthly request limit;
   - the module's monthly budget;
   - the global monthly budget.

   Reaching any of them returns 429.
7. **Fallback (optional).** Configure it per module with **Fallback provider** and **Fallback model**.
   - It is tried once, only after a retryable failure: a rate limit, a timeout or an outage.
   - Bad keys, unknown models and refusals never fall back.
   - Each attempt is recorded under its own provider and logged as `ai_fallback_used`.

Retries are bounded: the SDK retries at most once (0 for search), and the daily AI allowance (`aiBudget.js`) applies to all providers.

## Providers

| Provider | Key | Notes |
|---|---|---|
| OpenAI | API key from platform.openai.com (`sk-…`) | Responses API. Also used for Knowledge Base embeddings. |
| Anthropic (Claude) | API key from the Claude Console (`sk-ant-…`) | Messages API through `@anthropic-ai/sdk`, with structured outputs (`output_config.format`). There are no embeddings. Claude.ai subscriptions, sign-in sessions and browser cookies cannot be used and are never requested. |
| Vercel AI Gateway | AI Gateway API key | OpenAI-compatible endpoint `https://ai-gateway.vercel.sh/v1`; model ids look like `anthropic/claude-…`. |

### Claude specifics

- A `refusal` stop reason is reported as "The model declined this request".
- Structured responses cut off at `max_tokens` fail clearly instead of returning partial JSON.
- Output tokens have a floor of 1024, because adaptive thinking counts against `max_tokens`.
- Effort defaults to `low` for these short tasks when the model supports effort. Set it per module with **Claude effort**.

### Vercel AI Gateway billing

Requests are billed to the AI Gateway credits of the Vercel team that owns the key. The portal does not assume Token Pass credits exist and never picks a billing path itself.

**Test key** reads `GET /v1/credits`, which runs no inference. The card then shows:

- the balance;
- the total used;
- whether the key has a Token Pass.

Use a key from the municipality's own Vercel team.

### Card actions

| Action | Permission | Effect |
|---|---|---|
| Connect / Replace key | `ai.provider.configure` + `settings.secrets.edit` | Seals the key in encrypted settings (needs `SETTINGS_ENCRYPTION_KEY`). It is never returned: the UI shows `••••last4`. Keys set by an environment variable are read-only here. |
| Test key | `ai.provider.configure` | Free check: lists models, or reads Gateway credits. If a model is entered, also checks it is available. |
| Test request | `ai.provider.configure` | Sends one tiny generation, only when AI is enabled. It is recorded as `connection_test` usage. |
| Select models | `ai.models.manage` | Lists models visible to the key, with list prices. Selected models feed the module model pickers. |
| Set default | `ai.management.update` + `ai.models.manage` | Makes the provider and its default model the global default. |
| Enable / Disable | `ai.provider.configure` | You can't disable the default provider. |
| Disconnect | `ai.provider.configure` + `settings.secrets.edit` | Removes the saved key and disables the provider. It is refused for the default provider and for providers assigned to enabled modules. |

Test and model-discovery endpoints are throttled per administrator. Every action is written to `ai_audit_logs`. Audit entries hold only the masked key; administrator instructions are logged by length only.

## Costs: estimated vs actual

Costs shown in the portal are **estimates**:

- token counts × an administrator price override, when one is set for the model (`cost_source = estimated_admin_price`);
- otherwise token counts × the public Vercel AI Gateway list price (`estimated_list_price`);
- otherwise $0 (`none`), reported as "unpriced requests".

They are not provider invoices. Actual charges are in each provider's billing dashboard. Budgets are enforced against the estimates.

**Usage & Analytics** filters by date range, provider, model and module. It shows:

- totals;
- breakdowns by provider, model and module;
- a daily series;
- success and failure counts;
- average response time.

## Database: migration 076

`database/migrations/postgresql/076_ai_multi_provider.sql`:

- creates `ai_providers` (one row per provider: enabled, status, default model, selected models, price overrides, last success/failure/error/latency);
- seeds the OpenAI row from the existing settings, so OpenAI stays enabled with the same model and status;
- adds `ai_modules.provider`;
- adds `ai_usage_events.provider` and `ai_usage_events.cost_source`, and marks earlier usage as OpenAI;
- applies RLS plus the backend role grants.

Existing modules, credentials and budgets are not changed.

**Before the migration runs:** the code works in OpenAI-only mode. The UI says that migration 076 is needed, and provider actions other than OpenAI's return a clear 503.

**Rollback:** the statements are at the top of the migration file. Drop `ai_providers` and the three new columns; OpenAI keeps working.

## Security

- Keys are stored sealed in settings, or in `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` or `AI_GATEWAY_API_KEY`, which take precedence. They are read at call time.
- Keys are never sent to the browser, written to logs, or included in error messages. Provider errors are normalized to fixed messages without provider response bodies.
- All `/api/admin/ai/*` routes require CMS sign-in, the permissions above, CSRF on writes, and `Cache-Control: no-store`.
- Administrator system instructions are appended after the built-in safety rules, which they are told they cannot override. They are limited to 4,000 characters.

## Tests

`scripts/test-ai-providers.mjs` (part of `npm test`) covers:

- masking;
- error normalization;
- the global and module switches;
- default and assigned provider routing;
- clear failures with no silent switching;
- legacy behaviour before migration 076;
- the three monthly limits;
- cost estimation;
- usage recording;
- the fallback rules.
