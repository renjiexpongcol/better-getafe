# Bing and IndexNow

How the public website is prepared for Bing, how page changes are reported to search engines, and what has to be set up by hand. The portal is a React, Vite and Express application on Vercel, not Next.js.

## What is in place

| Part | Where |
| --- | --- |
| Sitemap (`/sitemap.xml`) and `robots.txt` | `server/index.js` |
| Titles, descriptions, canonical, Open Graph, X/Twitter, Organization, WebSite and breadcrumbs | `server/src/services/homepageMetadata.js`, `src/seo/siteMetadata.js` |
| Readable text and structured data of articles, barangays, offices, destinations, officials and broadcasts | `server/src/services/pageContent.js` |
| IndexNow service | `server/src/services/indexNow.js` |
| Submission queue and log | table `indexnow_submissions`, migration `078_indexnow_submissions_compat.sql` |

Every page is delivered as HTML with its own title, text and links, so a crawler does not need to run JavaScript. Unknown and deleted pages answer 404, and moved pages answer 308.

Previews stay out of search: Vercel's own addresses and `*.vercel.app` send `X-Robots-Tag: noindex` (`vercel.json`), and the server adds it to every preview deployment. Canonical links and the sitemap always use the production address (`APP_URL`). If a preview is ever given its own domain, add that host to the `X-Robots-Tag` rule in `vercel.json`, because the homepage is served without reaching the server.

## IndexNow

When an administrator saves public content, the service compares the public pages before and after the save. Only real changes are reported:

| Change | Reported as |
| --- | --- |
| A page becomes public | `published` |
| Its public content changes | `updated` |
| It is deleted, unpublished or renamed | `removed` (the old address) |

Covered: news, announcements, events, resolutions, destinations, offices, officials, barangays, emergency hotlines, managed pages and public broadcasts. The list that shows the page, such as `/news`, is reported with it. Drafts, autosaves, unlisted broadcasts and saves without a change are never reported. An article scheduled for later is reported after it goes live.

- Work runs after the administrator's save has been answered. A failure never blocks publishing.
- Up to 1,000 addresses are sent in one request.
- Connection and server errors are tried three times straight away, then again after 10 minutes, with growing pauses and a limit of 12 attempts. `Retry-After` is respected. Responses 400 and 422 are not retried.
- An updated page is not sent again within 10 minutes. New and removed pages are sent immediately.
- Waiting pages are resumed by the next save, by visits to the website (at most every five minutes) and by the daily job `/api/internal/jobs/indexnow`, which also deletes log rows older than 180 days.
- Only the production deployment sends anything.

The log records the address, change, first and last attempt time, response status, result and number of attempts. The latest 25 are in **Admin > Settings > System status > Search engine updates**.

### The key

IndexNow proves ownership by reading `https://www.bettergetafe.app/<key>.txt`, so the key is public by design and gives no access to anything. It is still read only from `INDEXNOW_KEY` and never written to the code or logs. To replace it, change the variable and redeploy.

## Setup

### 1. Vercel

1. Create a key: `node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"`
2. In the Vercel project open **Settings > Environment Variables** and add `INDEXNOW_KEY` with that value, for **Production** only.
3. Redeploy. Without the variable the feature stays off and nothing else changes.

### 2. Database

Apply migration 078 by following [DATABASE_MIGRATIONS.md](DATABASE_MIGRATIONS.md). It can be applied before or after the release. Until then pages are still submitted, but without a log or later retries.

### 3. Bing Webmaster Tools

1. Sign in at <https://www.bing.com/webmasters>.
2. Choose **Import** from Google Search Console. The website is already verified there, and Bing's help page says imported sites are verified automatically and their sitemaps are included.
3. If importing is not possible, add `https://www.bettergetafe.app` by hand and choose **Add CNAME record to DNS**. Add the record Bing shows in Vercel under **Domains > bettergetafe.app > DNS Records**, then select **Verify**.
4. Under **Sitemaps**, submit `https://www.bettergetafe.app/sitemap.xml` if it is not listed.
5. Use **URL Inspection** on the homepage and one article. New data usually takes about 48 hours to appear.

Bing's help page lists DNS auto verification, an XML file, a meta tag and a CNAME record. It does not list a TXT record; that is Google's method. The DNS methods need no code change.

## Checks after release

```sh
curl -I https://www.bettergetafe.app/robots.txt
curl -I https://www.bettergetafe.app/sitemap.xml
curl https://www.bettergetafe.app/<key>.txt
```

The last one must print the key. Then update an article and look at **Search engine updates**: `Sent (200)`, or `Sent (202)` while the key is being checked for the first time. `403` means the key file could not be confirmed.

To check that a visitor calling itself Bingbot is real, look up its IP address: the name must end in `search.msn.com` and lead back to the same address.

The domain uses Vercel's name servers with no Cloudflare in front. If a firewall or bot challenge is added later, allow verified search engine crawlers.
