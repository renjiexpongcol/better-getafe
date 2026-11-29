# Contact form Discord delivery

The public `/api/contact` endpoint validates the contact form, applies the existing rate limit and optional CAPTCHA, then forwards the message to Discord. This flow does not store contact submissions in PostgreSQL. A successful form response means Discord accepted the webhook request; if delivery fails, the endpoint returns an error so the resident can retry.

Configure `DISCORD_WEBHOOK_URL` as a server-only sensitive environment variable in Vercel for Production and any Preview environment where the form should work. For local development, set it in the ignored `.env.development.local` file. Do not add a webhook URL to source code, a `VITE_` variable, logs, or API responses. Rotate any webhook URL that has been shared in chat or another public surface before configuring it.

The Discord embed includes the resident's name, email address, selected category, subject, message, and a generated reference number. Use a private Discord channel with access limited to staff who handle public inquiries. Keep the webhook itself private and rotate it if it is exposed.
