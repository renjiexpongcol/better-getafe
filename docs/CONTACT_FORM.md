# Contact form

The form on `/contact` sends to `POST /api/contact`. The server checks the fields, applies the rate limits and the number check, then emails the message to the support inbox. The recipient is the "Send replies to" address in Admin → Settings → Email. It is chosen on the server and is not part of any request or response. Replies to that email go to the person who wrote.

A successful response means the mail server accepted the message. The server also keeps a copy in the `contact_messages` table, because a message can still fail to arrive after it was accepted. No admin screen shows this table yet. If email is turned off or refuses the message, the visitor is told that it was not sent.

## Number check

`GET /api/contact/challenge` returns a picture of a five-digit number and a signed ticket. The number itself is never returned as text. A ticket lasts 20 minutes and allows one attempt. It is signed with `AUTH_SESSION_SECRET`, so no extra setting is needed. This check does not use Google reCAPTCHA.

## Limits

`CONTACT_RATE_LIMIT_10M` and `CONTACT_RATE_LIMIT_24H` limit messages for each visitor and each email address.
