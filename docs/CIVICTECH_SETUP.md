# CivicTech submission setup

The CivicTech submission notification is sent only after a request is saved successfully. Reads, page views, searches, and failed submissions do not call Discord. The notification contains the generated reference, selected category, and portal area; it does not forward the resident's title or description.

Set `CIVICTECH_DISCORD_WEBHOOK_URL` as a **server-only sensitive environment variable** in Vercel for the intended deployment environments. For local development, put it in the ignored `.env.development.local` file. Never add the webhook URL to source files, browser-prefixed variables, logs, or API responses. If using a Discord webhook URL that has been shared in chat or another public surface, rotate it in Discord first and configure the replacement.

Apply `database/migrations/postgresql/059_civictech_requests.sql` through the repository's reviewed database migration procedure before enabling submissions. The endpoint stores submissions as `pending_moderation`; it does not automatically publish them.
