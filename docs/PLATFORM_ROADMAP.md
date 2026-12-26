# Platform audit and roadmap

Audited 2026-12-26 against the code, the schema reference and the public site.

## Verdict

Keep the current structure: one React application, one Express API, one PostgreSQL database, Redis and private media storage. It already contains most of the modules a digital municipal portal needs. Splitting it into microservices would add cost and failure points without solving a problem found in this audit.

| Area | Already in place |
| --- | --- |
| Modules | E-services with tracking, appointments, billing, contact and support, departments, emergency directory, calendar, assistant, open data, news, media, school, streaming |
| API | `/api/v1` alias, one audited access policy per endpoint, input limits, rate limits, request IDs |
| Access | Roles and permissions, MFA, CSRF protection, revocable sessions, audit logs |
| Data | Versioned migrations with checksums, private tables with row-level security, restricted runtime role |
| Operations | Health and readiness checks, redacted error centre, durable job records, encrypted backup and restore tools |

## Findings

| # | Finding | Effect | Status |
| --- | --- | --- | --- |
| 1 | A release accepted only its exact list of migrations | Sign-in, admin and all submissions stopped between a migration and its deployment, and after any rollback | Fixed, phase 1 |
| 2 | 130 foreign keys had no index | Request, payment and office lookups read whole tables as they grow | The 31 most relevant are in migration 077 |
| 3 | Page backgrounds were 1.6–2.7 MB PNG files | Slow first view on mobile data | Fixed, phase 1 |
| 4 | Officials, categories and popular services were cached without the label editors clear | Old content could remain after an edit | Fixed, phase 1 |
| 5 | Offices and the news feed were never cached; the feed loaded every article | Avoidable database work on each visit | Fixed, phase 1 |
| 6 | The API had no standard machine-readable reference | Harder to build a mobile app or integration | `docs/openapi.json`, phase 1 |
| 7 | No automated backup schedule is configured in this repository | Recovery depends on the database provider's plan or a manual backup | Decision needed |
| 8 | No outside uptime monitor or alert is configured in this repository | An outage is noticed only when someone reports it | Decision needed |
| 9 | Scheduled jobs run once a day; the continuous worker needs its own host | Failed notifications and scheduled newsletters can wait | Decision needed |
| 10 | `server/index.js` is about 4,000 lines and `src/index.css` about 12,000 | Changes in one area can affect another | Phase 2, started |
| 11 | News search reads the text of every article | Slows with thousands of articles | Phase 3 |
| 12 | OpenAPI responses are not described yet | Clients must inspect responses | Phase 3 |

## Phases

1. **Safe growth (done in code).** Items 1 to 6. Migration 077 still has to be applied by an operator.
2. **Smaller modules (started).** Categories, officials and barangays, and the media library now have their own route files with unchanged URLs. News, accounts and the document renderer remain in `server/index.js`; move one group at a time. Split page styles out of `src/index.css`.
3. **Volume.** Full-text search for news, described API responses, and a load test against a separate database.
4. **Operations.** Backups, monitoring and the worker, once the decisions below are made.

## Decisions needed

- Which backup service applies to the live database, how long copies are kept, and who tests a restore.
- Which uptime service watches `/health/live` and `/ready`, and who receives alerts.
- Whether to fund a small always-on worker or a more frequent scheduler.

## Adding a module

1. Put data access in `server/src/repositories` and routes in `server/src/services/<name>Routes.js`, exporting one `register<Name>Routes(app, guards)` function. Call it from `server/index.js`. Shared request helpers are in `routeHelpers.js`.
2. Declare every route in `apiEndpointPolicies.js`. Undeclared API routes are not served. Then run `npm run api:openapi`.
3. Use existing permissions or add one in the permission catalogue. Record administrative changes in the audit log.
4. Page every list, with a maximum limit. Index the columns used to filter and join.
5. For public reads, call `publicCacheHeaders(res, tag, seconds)` and clear the same tag when content is saved. Never cache a response that depends on who is signed in.
6. Follow the compatible migration rules in [DATABASE_MIGRATIONS.md](DATABASE_MIGRATIONS.md).
7. Load the page lazily through the route registry and keep its styles in its own file.
8. External clients should use `/api/v1` and treat `docs/openapi.json` as the reference. Keep existing fields; add new ones.
