# Diagnostics

## Everyday logs

`LOG_LEVEL` decides how much the server writes. All of it goes through
`server/src/services/logger.js`, which also removes passwords, tokens, cookies,
email addresses and phone numbers.

| Level | What it adds |
|---|---|
| `warn` (production default) | Errors, warnings, refused requests, and security or recovery events |
| `info` (development default) | Startup, restarts and other lifecycle events |
| `debug` | Each startup step, successful changes through the API, session renewals, Vite updates |
| `trace` | Successful API reads and session checks |

Errors and warnings cannot be switched off: `LOG_LEVEL=error` behaves as `warn`.
To see more for one run in PowerShell: `$env:LOG_LEVEL='debug'; npm run dev`.
To keep it, set `LOG_LEVEL` in `.env.development.local`.

In new code, use `logger.info('event_name', { fields })`. Use `logger.notice`
only for a security or recovery event that production must always record. A
background worker that polls should report through `createWorkerStatusLog`.

The flags below are separate and add detail while you investigate a problem.

## Diagnostic flags

Two Vercel Feature Flags turn on detailed logging. Both are off by default and
independent of each other.

| Flag | Turn it on when |
|---|---|
| `app_diagnostics_enabled` | Pages or APIs fail, are slow, or show "temporarily unavailable" |
| `auth_diagnostics_enabled` | People cannot sign in, are signed out, or see "Access denied" |

## Use them

1. In Vercel, open the project, then **Flags**, and turn the flag on for the
   environment you are investigating. No redeploy is needed.
2. Wait about 30 seconds and open any page of the portal.
3. Open **Logs** and search for `diagnostics_state`. This line confirms that the
   server has seen the change. Each server instance writes its own.
4. Repeat the action that fails, then search for one of the events below. Read
   `hint`, `reason` and `causes` first.
5. Turn the flag off again when you are done.

To follow one request, copy its `X-Request-Id` response header (browser developer
tools, **Network**) and search the logs for it.

## Events

| Event | Flag | Meaning |
|---|---|---|
| `diagnostics_state` | either | The flags changed on this server |
| `request_failed` | app | An API request answered 4xx or 5xx, or a page answered 5xx |
| `request_slow` | app | A request took 3 seconds or longer |
| `request_aborted` | app | The visitor left before the answer was sent |
| `browser_error` | app | A page crashed in a visitor's browser |
| `auth_request` | auth | The outcome of a sign-in, MFA, password, sign-out, session or Google request |
| `access_denied` | auth | Any other API request refused with 401 or 403 |
| `token_refresh_failed` | auth | A session could not be renewed |
| `authentication` | auth | The sign-in decision, with an anonymous `account_id` and `client_id` |
| `session_revoked`, `explicit_logout` | auth | A sign-out |

Healthy requests, and signed-out visitors browsing public pages, are not logged.

## Reading a line

```json
{
  "event": "request_failed", "severity": "error", "request_id": "989ec8cb-…",
  "method": "GET", "path": "/api/news", "status": 503, "duration_ms": 18,
  "response_message": "News is temporarily unavailable.",
  "causes": [{
    "source": "database", "statement": "SELECT count(*)::int AS total … FROM news n",
    "code": "42P01", "message": "relation \"news\" does not exist",
    "stack": ["at async getNewsPage (server/src/repositories/newsPage.js:39:33)"]
  }],
  "hint": "A table, column or function is missing. A database migration has probably not been applied.",
  "database_queries": 1, "database_ms": 12
}
```

- `response_message`: what the visitor saw.
- `causes`: the errors behind it, earliest first, including errors the server
  caught and replaced with a safe message.
- `reason`: a short code for a refusal, such as `no_session`,
  `session_invalid_or_expired`, `insufficient_permission`, `redis_unavailable`
  or `application_not_ready`.
- `hint`: what to check. Absent when the cause is not a known pattern.
- `dependencies`, `missing_tables`, `required_permissions`: present when relevant.
- `database_ms` compared with `duration_ms` shows whether the database is the slow part.

## When the flags cannot help

- If the server cannot start at all, the application never loads. Look for
  `application_bootstrap_unavailable`, which is always logged with a `code`.
- `/api/public-data/*`, weather and health checks run outside the application on
  Vercel and are not covered.
- Diagnostics turn off if Vercel Flags errors, does not answer, or lacks the
  flag. They are always off outside Vercel unless `FLAGS` holds an SDK key.
- The Error Center in the admin portal is separate and always on.

## Privacy and retention

- Request bodies, query strings, cookies, authorization headers and SQL
  parameters are never recorded. One-time newsletter tokens in addresses are
  replaced with `:token`.
- Passwords, tokens, keys, connection-string credentials, email addresses,
  Philippine mobile numbers and IP addresses are masked in all text, including
  error messages. Masking works on patterns, so read a line before sharing it.
- Lines include the internal user ID and role of a signed-in user. Treat them as
  personal data.
- Lines are kept only in Vercel Logs, for as long as the plan or log drain keeps
  them. A failing busy site writes many lines, so do not leave the flags on.
