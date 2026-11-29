# Better Getafe resource optimization

Implementation and verification record, 29 November 2026 (Asia/Manila).

## 1. Executive summary

The implementation reduces repeated database inspection, settings reads, Redis round trips, news transfers and media relationship queries. It adds short, explicitly public CDN caching, bounded resumable jobs, lazy OpenAI loading, shared AI safety ceilings, dataset batching and protected resource observations. Authentication, CSRF, MFA, ownership rules, private response caching and installation identity checks remain enforced.

This is **not a certification that the entire government portal is eligible for Hobby, that every feature fits its limits, or that provider suspension is impossible**. The limitations below are operational requirements, not measured savings.

## 2. Audit coverage and principal causes

The reproducible source audit covered 499 JavaScript/TypeScript files across `api`, `server`, `src`, `apps`, `packages`, `services` and `scripts`: approximately 3.6 MB of source. Its candidate inventory recorded 103 timer sites, 13 listener sites, 8 synchronous filesystem sites, 16 schema-write sites, 232 caching sites, 70 outbound-call sites and 373 pagination references. These are inspection candidates, **not counts of defects**. Tests, command-line maintenance and local development legitimately contain many of them.

Principal findings:

- Runtime readiness invoked complete catalog/definition/seed inspection rather than a small compatibility check.
- Public configuration forced a complete settings reload on each request.
- Azure selection disabled the public news response cache.
- News listings transferred every article, filtered and paginated in Node, loaded complete employee accounts, and queried media relationships per article.
- Redis cache hits took two sequential commands. Long resource names could collide after truncation. An invalidation racing a loader could repopulate a newer cache generation with old data.
- Notification outboxes held transactions while nested repositories requested another connection, conflicting with the one-connection Fluid pool.
- Queued mail recovery could reclaim another worker's active delivery. Queue consumers otherwise depended on persistent intervals.
- AI modules imported OpenAI during application import, rebuild jobs could index an entire source, and there was no common atomic daily request/reservation ceiling.
- Public statistics still depended on CMS bootstrap and aggregated large selections inside a single function response.

## 3. Critical issues discovered

The cache collision, invalidation race, nested-connection stall and active-email recovery race have regression coverage. The weather location handler also referenced an undefined `fetchImpl`; that reference is now injectable and defined.

The branch contained an unrepresented migration, `060_civictech_discord_delivery.sql`. It both adds retry columns and requeues a specific historical CivicTech submission. The connected production database has 61 migrations and contains that submission. **This migration was not applied and the submission was not changed.**

The branch manifest now includes the migration's seven schema objects, verified against two fresh local PostgreSQL databases. Existing trusted Supabase extension/vector definitions were retained. Historical migration checksums and definitions were not edited. Core runtime compatibility allows this specific optional delivery-metadata migration to remain pending, reports `outdated`/degraded status, and continues to reject unrelated missing migrations, schema objects or detected role failures.

## 4. Files and modules changed

| Area | Main files |
| --- | --- |
| Function entry and routing | `api/index.js`, `server/index.js`, `server.js`, `vercel.json` |
| Runtime database checks | `server/src/database/runtime.js`, `readiness.js`, `server/src/config/supabaseSetup.js` |
| Queries and connections | `server/src/repositories/newsPage.js`, `contentMediaRepository.js`, `server/src/services/postgres.js`, `postgresPool.js`, `authorizationService.js`, `requestScope.js` |
| Cache correctness and CDN | `cacheService.js`, `publicCache.js`, `backgroundTask.js`, `managedContentRoutes.js`, `settingsRoutes.js`, `server/src/infrastructure/redis/redisClient.js`, `redisKeys.js` |
| AI and jobs | `aiBudget.js`, `openAiClient.js`, `optionalWork.js`, `aiManagement.js`, `aiKnowledgeBase.js`, `aiResidentAssistant.js`, `aiSmartSearch.js`, `aiRoutes.js`, `knowledgeRebuild.js`, `serverlessJobs.js`, `scheduledJobs.js`, `redisInfrastructure.js`, `eserviceRoutes.js`, `staffNotifications.js` |
| Statistics and weather | `publicDataHandler.js`, `publicDataRoutes.js`, `statisticsService.js`, `publicWeather.js`, `websiteAnalyticsRoutes.js` |
| Browser and monitoring | `src/context/PublicConfig.jsx`, `src/services/publicDataApi.js`, `statisticsBatches.js`, `requestCache.js`, `securityFetch.js`, `securitySurfaces.js`, `src/components/AdminSettings.jsx`, `infrastructureHealth.js`, `resourceStatus.js` |
| Reproducible checks | `scripts/audit-resources.mjs`, `measure-public-api.mjs`, `test-resource-efficiency.mjs`, `test-authorization-efficiency.mjs`, `test-bounded-jobs.mjs`, `test-public-data-runtime.mjs`, `verify-email-leases.mjs` |

The working tree also retains the earlier HTTPS, database-pooling, Azure-only storage and resident-preferences cancellation fixes. They are not counted as new performance measurements in this report.

## 5. Architecture

Static React/Vite assets remain CDN-delivered. The API has a dependency-free liveness path, an independent weather path and an independent public-statistics path. CMS/auth routes share a lazily initialized application, configuration and database resources within each function instance.

Normal schema readiness performs two bounded SQL queries for tables, installation identity and migration history. Full columns, constraints, functions, policies, grants and seed inspection remains in explicit database maintenance/admin workflows. Normal requests neither reconstruct schema nor seed authorization catalogs. First-account group membership remains an account-lifecycle operation.

Request-scoped authorization memoization uses `AsyncLocalStorage`; it is not shared across requests or users. Resource-sensitive work is bounded; in-memory state is an optimization and never durable job storage.

## 6. Browser/API request optimizations

- Existing route request sharing, cancellation subscriptions, private memory-only caching and public consent-controlled tab caching are retained.
- Expired memory entries are removed and request-cache/cooldown maps are capped.
- Session renewal no longer invalidates unrelated public/private page data. Account-changing operations continue to invalidate it.
- Public configuration can use the CDN instead of explicitly bypassing HTTP caching; browsers still revalidate it.
- Statistics metadata has a five-minute route cache; large query selections are split into bounded HTTP exchanges and combined in the browser for the complete report/export. An explicit payload-size rejection can trigger smaller batches.
- The public assistant-config request omits credentials. AI interaction remains rate limited and uncached.

Fresh CSRF tokens for mutations remain intentional: they are bound to session/reset cookies that rotate during authentication. This implementation does not trade CSRF correctness for fewer requests.

## 7. Database

News filtering, ordering, counts and pagination run in PostgreSQL. The published/future/draft boundary is applied before returning rows. Event/month/day/category/search filters and administrative counts remain available. Ordering has a deterministic ID tie-breaker.

Only page authors' IDs/names and one batch of media relationships are loaded. Authorization permission/policy reads are batched across groups, retaining ownership conditions and deny precedence.

The production database host identifies `ap-southeast-2`; `syd1` remains the configured execution region. Session pooling on port 5432 is retained because existing advisory-lock and transaction behavior depends on session semantics. Fluid uses the existing shared, lifecycle-attached pool with one connection, short idle retirement, bounded connection/query timeouts and bounded session-capacity retries. No transaction-pooler switch or blind index migration was performed. Synthetic plans were inspected; a tiny fixture's sequential scan does not justify adding a production index without representative workload evidence.

## 8. Redis

An initialized client is reused without a repeated PING. Atomic cache reads resolve the version and value in one Lua command. Cache resources use SHA-256 identities rather than truncated query text. Writes stay bound to the generation observed before loading, deletion uses the current generation, negative entries share publication invalidation, and loaders are coalesced without retrying a failed database load.

Cache payloads and concurrent refreshes are bounded. Cache failures can fall back to authoritative reads; authentication, idempotency, locks and AI allowance checks retain their required failure behavior. Installation identity is consistent when public statistics initialize Redis before CMS inspection. Preview/environment namespace isolation remains in place.

## 9. Cache architecture and freshness

| Response | CDN policy | Invalidation/privacy |
| --- | --- | --- |
| Public bootstrap configuration | 5 seconds | Public-key settings saves purge its tag; browser revalidates |
| Published managed content | 30 seconds; actions/hotlines 5 seconds | Per-content tag and Redis generation on save |
| Explicitly public news lists | 30 seconds; important lists 5 seconds | News mutation invalidation; published DTOs only |
| Explicitly public news articles | 30 seconds | Article tag; negative entries share its generation |
| Published article images | 60 seconds | News tag; streamed Azure source |
| Statistics GET metadata | 300 seconds | Time-based external snapshot; source/retrieval metadata retained |
| Statistics POST selections | No shared response cache | Bounded provider result cache and browser assembly |
| Weather | Existing resource-specific policies | Advisories retain short expiry and no stale emergency extension |
| Auth, sessions, resident/admin data | Private/no-store | Never enters public CDN cache |

Vercel-specific CDN headers are used; browser persistence is not implied. Purges use targeted hard removal through `@vercel/functions`. Purge failure is logged; short TTLs bound fallback staleness. Purge propagation and in-flight responses are not a cross-provider transaction, so this is not an absolute instantaneous-unpublish guarantee. Sensitive private content is excluded rather than relying on purge timing.

## 10. Background work

Production does not start the local permanent workers/listener intervals. Authenticated bounded jobs handle notifications, knowledge and integrations. Existing PostgreSQL/Redis queues retain durable state, retry bounds, leases, restore-approval gates and idempotency. Mail delivery remains at least once: SMTP delivery followed by an interrupted acknowledgement can require operator reconciliation.

Notification outboxes commit fenced two-minute claims before nested reads. Email claim/processing/lease operations are atomic, recovery only reclaims expired leases, and malformed/exhausted jobs go to the existing bounded dead-letter mechanism. Successful interactive writes can opportunistically wake bounded notification processing using `waitUntil`; the queue is still authoritative if the request is terminated.

Knowledge rebuilds expand fifty IDs plus a persisted continuation per job. Deleted/unpublished records are included for derived-index removal. Unchanged content hashes/metadata/embedding versions skip embedding and rewrite work. Optional providers have timeouts; indexing failures remain visible.

Daily Hobby cron is only a fallback. Existing external authenticated triggers can resume the bounded queues in five-minute idempotency windows. **Daily cron alone cannot guarantee timely notification delivery, high indexing throughput or frequent integration synchronization.** No external scheduler or paid worker was provisioned.

## 11. Vercel configuration

`fluid: true` is explicit. Project inspection also reported Fluid enabled. Hobby's Standard allocation is platform-managed (2 GB / 1 vCPU); Performance Compute is not requested. Runtime stays in Sydney. The API ceiling is 180 seconds to accommodate the existing external-statistics timeout and bounded dataset operations, within the documented 300-second Hobby Fluid maximum; this is a ceiling, not a target duration.

The production optimization release retains the live 61-migration source baseline and excludes the unrelated Discord requeue migration/retry cron. It adds daily notifications, knowledge and integration fallback crons. Root branch configuration also retains its existing Discord cron for a separately reviewed migration rollout.

## 12. Security and privacy

No production resident records, migrations, access policies or authentication settings were modified by this audit. Private data never enters a shared public response cache. MFA, CSRF, session revocation, permission denies, ownership checks, TLS validation and trusted proxy behavior remain enforced. Public payloads use existing allowlisted DTOs; whole employee accounts are no longer fetched for page author labels.

Azure remains the private, installation-owned container configured earlier. Existing Media Library uploads use short create-only SAS permissions, then authoritative size/type/checksum/ownership verification and pending-upload handling. Folder listing is paginated; the existing browser generates WebP previews. Private file routes remain authenticated. No public-container conversion, bucket-policy change or storage-provider migration was performed.

Verification used synthetic local SQL records and a uniquely namespaced Redis fixture. No SMTP messages, AI provider requests or resident account writes were used for the integration checks. Local startup verification disabled background delivery using `GETAFE_DISABLE_BACKGROUND_JOBS=1` for that test process only.

## 13. Measurements

Measurements and logs are generated under ignored `artifacts/resource-audit/` and can be regenerated with the scripts in section 16.

| Check | Before | After | Interpretation |
| --- | --- | --- | --- |
| Cache hit Redis commands | 2 sequential GETs | 1 atomic command | Instrumented module test; not a billed-usage estimate |
| Runtime schema inspection | Full catalog, definition and seed queries | 2 bounded queries | Query-count contract; full inspection retained separately |
| Concurrent cache loaders | Previously vulnerable paths audited | 40 callers share 1 loader | Controlled concurrency fixture |
| News rows transferred for a 10-row page | 130 | 10 | Synthetic local PostgreSQL fixture, 90 eligible published rows |
| Page SQL reads | All-row filtering in Node | 2 for count/page, plus bounded lookup batches | Synthetic SQL and source-path verification |
| Local query plan | No comparable production plan | 0.124 ms planning / 0.134 ms execution | Tiny synthetic fixture only; not a resident-traffic latency claim |
| Initial root JS chunk | 349,167 bytes / 109,483 gzip | Approximately 349 KB / 110.5 KB gzip | Existing lazy route architecture retained; no bundle-size reduction claimed |
| Baseline public home API | 555 / 406 ms, MISS / MISS | 199 / 118 ms, HIT / HIT | Two sequential Internet samples; network time included |
| Baseline public events API | 361 / 368 ms, MISS / MISS | 54 / 54 ms, HIT / HIT | Empty published dataset at measurement time |
| Baseline current weather | 1069 / 92 ms, MISS / HIT | Already CDN-cached | Existing behavior, not counted as a new improvement |

The signed-out homepage baseline made 14 API requests and loaded no admin/editor/chart chunks. A local homepage/news browser check completed without page errors. The production browser still observed four `requireLazy` errors. Their stacks point to the cross-origin Facebook page-plugin iframe; no portal-origin JavaScript errors were observed. That upstream embed issue is recorded rather than suppressed. The after-load made 13 GET requests plus two synthetic analytics POSTs, compared with 14 GETs in the baseline. The analytics timing differs, so no normalized total-request reduction or bundle-size reduction is claimed.

Actual billed Active CPU, Provisioned Memory, monthly invocations, account transfer and monthly Redis usage were **not available as verified historical series**. The new protected status view shows actual observations from the current process and provider-dashboard links. Its counters reset on cold start and are explicitly not monthly quota meters. Broad percentage-reduction targets are not claimed.

### Final live verification

The tested production snapshot passed 45 production tests and 14 resource tests. The root branch also passed all 133 main tests, all 45 production tests, the resource suite, undefined-variable lint, the production build and the desktop/mobile infrastructure UI check. Runtime dependency audit reported zero vulnerabilities. The deployment build reported a 41.61 MB function in Sydney and 61 seconds of build duration; billable CPU/memory build/runtime measurements were unavailable.

Promoted deployment: **dpl_Dot5eCpGo8rqYi4MqdJPQdgSbN6K**, [public portal](https://better-getafe.vercel.app), [deployment inspection](https://vercel.com/lgu-getafe/better-getafe/Dot5eCpGo8rqYi4MqdJPQdgSbN6K).

Live observations after promotion:

- Public home: 199 / 118 ms, both CDN HIT; public events: 54 / 54 ms, both HIT. These are warmed, sequential samples of empty published content, not a load-test or cold-start claim.
- Public configuration: MISS at 945 ms, then HIT at 43 ms. Public statistics coverage: MISS at 1287 ms, then HIT at 42 ms. Assistant configuration returned HIT as well.
- A targeted hard purge of only managed-content-home produced MISS followed by HIT. This verifies deployed cache tagging and provider invalidation without changing a publication or resident record. Automatic editor-save purging was not exercised through a real production account.
- Signed-out auth/me remained 401 with private/no-store headers and did not become a CDN hit. Readiness was healthy; HTTPS CSRF token issuance succeeded.
- Google initialization returned 307 to accounts.google.com with the registered HTTPS /auth/callback URI and S256 PKCE. No real Google account was signed in for this check.
- The homepage rendered successfully. It made 13 GETs plus two synthetic analytics POSTs; 62 portal-host script resources were observed, with no unrelated admin/editor/chart chunks. The only captured JavaScript errors originated inside Facebook's page-plugin iframe.

The production release and root branch were both checked with their respective schema manifests. No production schema migration, historical requeue, test email or AI provider invocation was performed. A successful Vercel runtime-log query returned zero application_bootstrap_unavailable records for this deployment in the checked twenty-minute window. The temporary local development and PostgreSQL test servers were stopped.

## 14. Remaining limitations and audit conclusions

- Confirm institutional-government eligibility with Vercel. Resource efficiency does not establish plan eligibility.
- Daily Hobby cron has hourly precision and does not provide continuous workers. Prompt recurring work needs an existing external authenticated trigger or a separately approved hosting/scheduling decision.
- Legacy resident avatar/document routes still proxy some private binary bodies. Vercel's request/response payload ceiling can be lower than those routes' local 5/10 MB limits. The direct Media Library flow must not be reused for private resident documents without a dedicated ownership-bound private-upload/finalization protocol. Large private-file transport is **not certified by this rollout**; it remains a distinct gap rather than silently lowering the application's advertised limits.
- Very large individual statistics records can still exceed a provider/function payload limit even after selection splitting. Browser exports assemble complete rows in client memory; unlimited browser-memory/export guarantees are not made.
- Existing analytics batching, event receipts, daily rollups and retention commands were retained. No new production deletion/sampling policy was enabled. A review of actual event volume and an approved retention schedule is still required for long-term capacity planning; audit/security events were not sampled.
- Private sign-in completion, MFA and resident/staff write flows were covered by existing regression tests, not by impersonating a real resident in production. Production account-specific verification still requires that account's normal interactive authentication.
- A successful job batch does not prove an empty backlog. Check durable job state and delivery history; provider failure or daily-only scheduling can leave work pending.
- Public read caching can tolerate only its declared bounded staleness; emergency/advisory freshness must not be extended to chase hit-rate targets.

## 15. Environment and external configuration

Existing required configuration remains: exact HTTPS `APP_URL`, stable session/encryption secrets, the verified restricted `DATABASE_URL`, managed Redis, Azure account/container/installation identity/credentials, Google OAuth settings, and optional provider credentials. Never substitute the legacy Supabase project URL or switch pooler mode merely to improve a benchmark.

New optional AI safety controls:

| Variable | Default | Meaning |
| --- | --- | --- |
| `AI_DAILY_REQUEST_LIMIT` | `500` | Shared daily provider attempts, including retries, UTC reset |
| `AI_DAILY_TOKEN_RESERVATION_LIMIT` | `2000000` | Conservative input-byte/protocol/max-output reservation ceiling; not measured billable tokens |
| `AI_MAX_CONCURRENT_REQUESTS` | `3` | Per-instance interactive AI work limit |
| `GETAFE_DISABLE_BACKGROUND_JOBS` | unset | Disable local background delivery for read-only development verification |

`CRON_SECRET` must be at least 32 characters for internal job authentication. Public CDN purging uses Vercel runtime context; no Vercel API token is exposed to the browser. AI daily ceilings are not a USD spend guarantee; use provider-reported usage/budget controls for monetary limits. All other providers' quotas must be checked in their own accounts.

## 16. Reproduction and deployment

From the repository, with its installed locked dependencies:

```powershell
npm run audit:resources
npm run test:resources
npm test
npm run test:production
npm run lint:undefined
npm run build
node scripts/test-infrastructure-status-ui.mjs
node scripts/measure-public-api.mjs https://better-getafe.vercel.app public-sample
```

`node --experimental-test-module-mocks scripts/verify-email-leases.mjs` is an explicit managed-Redis integration check. It reads local connection configuration privately, uses a unique namespace, cleans only its fixture keys and never sends messages. It is not part of an unattended public build.

Local development remains `npm run dev` at `http://localhost:5173`. For a read-only smoke test against the shared configured database, set `GETAFE_DISABLE_BACKGROUND_JOBS=1` in that process to prevent background deliveries. The optional Discord migration is reported rather than automatically applied.

Build/deploy an isolated snapshot of the approved release; exclude `.env*`, generated artifacts, local data and dependencies from upload using the existing ignore rules. Verify protected deployment readiness, auth/CSRF, public DTOs and cache headers before promotion. Do not deploy the root branch's unrelated migration/retry changes implicitly.

## 17. Migration instructions

The production optimization release requires **no schema migration**. The branch's corrected manifest is for all 62 version-controlled migrations. Its additional `060` migration requires a separate operator review because its SQL updates a real historical submission and can cause a Discord notification to be retried. Do not run a blanket production migration command as part of this optimization rollout.

Schema reference evidence came from a disposable local PostgreSQL 17 installation, not by reconstructing or changing production schema. Existing Supabase-specific reference objects were preserved; only the verified additive delta was merged.

## 18. Rollback

Promote the previously healthy deployment `dpl_5GHY6Sg7gfFVtwccL3pJSb4bwYoc` if the new release regresses. No production schema/data rollback is necessary. Public caches may be purged by their targeted tags; Redis cache generations expire naturally. Do not delete session/security keys or change installation identity as a cache-reset shortcut.

A rollback can restore the old persistent-worker requirement for queued processing. Durable pending/processing state should be inspected before resuming any old external worker; do not replay all mail or historical integration jobs blindly.

## 19. Capacity estimates

No forecast is presented as measured usage. With `V` visits/month, `F` actual uncached function invocations/visit and measured mean CPU `C` milliseconds/invocation, the request component is approximately `V × F × C / 3,600,000` CPU-hours. Add jobs, cold starts and other workloads. At 10,000 visits, an assumed `F=5`, `C=20` gives 0.278 CPU-hours; `F=14`, `C=100` gives 3.889 CPU-hours. These are scenarios, not measurements or admission limits.

Transfer is `visits × measured compressed bytes`, plus downloads and jobs. An assumed 1 MB/visit at 10,000 visits is about 10 GB before other traffic. Existing media and private downloads can dominate. CDN hits still consume requests/transfer, and Azure/OpenAI/Redis/Supabase have separate allowances.

Provisioned Memory is billed for allocated memory/time under Fluid's accounting and shared concurrency, not simply the sampled RSS. Do not multiply RSS by per-request latency and label it a Vercel bill. Use Vercel's account measurements for monthly memory projections and margin.

## 20. Current Hobby constraints and operational guidance

Official documentation checked on 29 November 2026 lists 4 Active CPU hours, 360 GB-hours Provisioned Memory, 1,000,000 function invocations, 100 GB Fast Data Transfer and 10 GB Fast Origin Transfer as Hobby included usage. The Fluid duration maximum is 300 seconds. Cron allows up to 100 jobs, each no more frequently than daily, with per-hour precision. These are plan allowances, not reserved capacity for this one portal; other projects and resources can share account limits.

Check provider dashboards regularly, measure uncached traffic and populated media/report payloads, set alerts/provider budgets where available, review backlogs, and retain margin rather than targeting 100% utilization. Local process observations cannot detect all account-wide quota pressure. Optional AI work can be rejected at its measured/configured concurrency, memory or atomic daily allowance boundaries; essential authentication/security decisions are not bypassed to save resources.

Sources:

- [Hobby allowances](https://vercel.com/docs/plans/hobby)
- [Standard memory/CPU](https://vercel.com/docs/functions/configuring-functions/memory)
- [Cron restrictions](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)
- [Fluid execution and billing](https://vercel.com/docs/functions/usage-and-pricing)
- [Public CDN caching](https://vercel.com/docs/caching/cdn-cache)
- [Tagged cache invalidation](https://vercel.com/changelog/tag-based-cache-invalidation-now-available-for-all-responses)
- [Vercel plan eligibility/pricing](https://vercel.com/pricing)
- [Vercel terms](https://vercel.com/legal/terms)
- [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres)

The pricing page describes Hobby as personal/noncommercial; the terms use personal or noncommercial wording. The reviewed documents do not establish this institution's specific eligibility. Obtain confirmation for this deployment rather than treating the absence of ticket sales or advertising as sufficient evidence.
