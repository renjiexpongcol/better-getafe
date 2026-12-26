# Feature flags

These switches are controlled in Vercel Flags (Vercel dashboard, project, **Flags**). The admin portal shows them as read-only.

| Flag in Vercel | Portal setting | What it does |
|---|---|---|
| `maintenance-mode` | `maintenance.enabled` | Closes the public site |
| `file-uploads` | `features.uploads` | Profile photo and media library uploads |
| `admin-reports` | `features.reports` | Reports in the admin portal |
| `public-registration` | `features.publicRegistration` | New resident accounts |
| `ai-features` | `features.ai` | Every AI feature. AI Management still chooses the modules |
| `home-greeting` | `homepage.showGreeting` | Homepage greeting |
| `home-next-event` | `homepage.showNextEvent` | Next event countdown |
| `home-animated-background` | `homepage.heroMotion` | Animated shoreline |
| `home-rotate-photos` | `homepage.rotatePhotos` | Changing background photos |
| `live-updates` | `homepage.liveUpdates` | Notices about new content |
| `motion-effects` | `homepage.animations` | Page animations |

The maintenance message, finish time and allowed IP addresses stay in the admin portal. Set them before turning on `maintenance-mode`.

## How it works

- `server/src/config/VercelFlagsProvider.js` reads all flags together and reuses the answer for 30 seconds. A change can take about a minute to reach open pages.
- Deployments on Vercel identify themselves, so no key is needed. To read the flags elsewhere, set `FLAGS` to an SDK key. Without either, for example in local development, the saved portal settings apply and stay editable.
- If Vercel Flags stops answering, a running server keeps the last answer. A server that has never had an answer uses the saved portal setting, which can then be edited in the portal.
- If a flag is deleted or archived in Vercel, its saved portal setting applies again.

## Adding a flag

Create a boolean flag in Vercel, then add its setting and flag name to `vercelFlags` in `VercelFlagsProvider.js`.

## Diagnostics flags

| Flag in Vercel | Portal setting | What it does |
|---|---|---|
| `app_diagnostics_enabled` | `diagnostics.application` | Logs why requests fail or are slow |
| `auth_diagnostics_enabled` | `diagnostics.authentication` | Logs why sign-in, sessions or permissions are refused |

Both default to off and are read only from Vercel. See [DIAGNOSTICS.md](DIAGNOSTICS.md).
