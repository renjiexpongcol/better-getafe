import express from 'express';
import crypto from 'node:crypto';
import { installPublicDataRoutes } from './publicDataRoutes.js';
import { AdaptiveTrafficProtector, isTrustedProxyAddress } from './trafficProtection.js';

const app = express();
const traffic = new AdaptiveTrafficProtector();
let starting, retryAt = 0;
app.disable('x-powered-by');
app.set('trust proxy', (address, hop) => process.env.VERCEL === '1' ? hop === 0 : isTrustedProxyAddress(address));
app.use((req, res, next) => {
  req.requestId = crypto.randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
app.use(traffic.middleware());
app.use(express.json({ limit: '4mb' }));
installPublicDataRoutes(app);
app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((error, _req, res, _next) => res.set('Cache-Control', 'no-store').status(error.status === 413 ? 413 : 400).json({ error: 'Invalid public data request.' }));

// Public upstream data remains usable when CMS settings/databases are down.
// There are no listeners, workers or schema/configuration initialization here.
export async function publicDataHandler(req, res) {
  if (Date.now() >= retryAt) {
    starting ||= traffic.start().then(ready => { retryAt = Date.now() + (ready ? 60000 : 15000); }).finally(() => { starting = null; });
    await starting;
  }
  return app(req, res);
}
