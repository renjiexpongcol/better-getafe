// Settings that are switched on and off in Vercel Flags instead of the admin
// portal. The saved portal value is used only when Vercel has no answer.
export const vercelFlags = Object.freeze({
  'maintenance.enabled': 'maintenance-mode',
  'features.uploads': 'file-uploads',
  'features.reports': 'admin-reports',
  'features.publicRegistration': 'public-registration',
  'features.ai': 'ai-features',
  'homepage.showGreeting': 'home-greeting',
  'homepage.showNextEvent': 'home-next-event',
  'homepage.heroMotion': 'home-animated-background',
  'homepage.rotatePhotos': 'home-rotate-photos',
  'homepage.liveUpdates': 'live-updates',
  'homepage.animations': 'motion-effects',
  'diagnostics.application': 'app_diagnostics_enabled',
  'diagnostics.authentication': 'auth_diagnostics_enabled',
});

// Diagnostics fail closed: a flag that is missing or unreadable is off, never
// the last answer Vercel gave.
const failClosedSettings = ['diagnostics.application', 'diagnostics.authentication'];

const REFRESH_MS = 30_000;
const WAIT_MS = 2_000;

async function createVercelClient(env) {
  const { createClient } = await import('@vercel/flags-core');
  const options = { stream: { initTimeoutMs: 1_500 }, polling: false };
  // Deployments sign in with their own Vercel identity. An SDK key is only
  // needed to read the flags from somewhere else.
  return env.FLAGS ? createClient(env.FLAGS, options) : createClient(options);
}

export class VercelFlagsProvider {
  constructor({ env = process.env, createClient = createVercelClient, now = Date.now, waitMs = WAIT_MS } = {}) {
    this.enabled = env.VERCEL === '1' || Boolean(env.FLAGS);
    this.createClient = () => createClient(env);
    this.now = now; this.waitMs = waitMs;
    this.values = {}; this.attemptedAt = -Infinity; this.pending = null; this.failing = false;
  }

  // Call this while handling a request: Vercel's identity token belongs to
  // the request. Every flag is read at once and the answer is reused for 30
  // seconds, because Vercel bills each read.
  async refresh() {
    if (!this.enabled) return this.values;
    if (!this.pending && this.now() - this.attemptedAt >= REFRESH_MS) {
      this.attemptedAt = this.now();
      this.pending = this.read().finally(() => { this.pending = null; });
    }
    if (this.pending) {
      let timer;
      // A slow answer must not hold up the page. It is applied when it arrives.
      const timedOut = await Promise.race([this.pending, new Promise(resolve => { timer = setTimeout(resolve, this.waitMs, true); })]);
      clearTimeout(timer);
      if (timedOut) this.closeDiagnostics();
    }
    return this.values;
  }

  closeDiagnostics() {
    if (failClosedSettings.every(setting => this.values[setting] === false)) return;
    this.values = { ...this.values, ...Object.fromEntries(failClosedSettings.map(setting => [setting, false])) };
  }

  async read() {
    try {
      this.client ??= await this.createClient();
      const results = await this.client.bulkEvaluate(Object.values(vercelFlags).map(key => ({ key })));
      const missing = [], values = {};
      let answered = false;
      for (const [setting, flag] of Object.entries(vercelFlags)) {
        const result = results[flag];
        if (result && result.reason !== 'error' && typeof result.value === 'boolean') { values[setting] = result.value; answered = true; }
        else { missing.push(flag); if (failClosedSettings.includes(setting)) values[setting] = false; }
      }
      // No answer at all is an outage: keep what Vercel said last.
      if (!answered) throw new Error('No flag could be read.');
      this.values = values;
      const incomplete = missing.join(', ');
      if (incomplete && incomplete !== this.incomplete) console.warn(JSON.stringify({ event: 'vercel_flags_missing', flags: missing }));
      this.incomplete = incomplete;
      if (this.failing) logger.notice('vercel_flags_recovered', {});
      this.failing = false;
    } catch (error) {
      this.closeDiagnostics();
      if (!this.failing) console.warn(JSON.stringify({ event: 'vercel_flags_unavailable', reason: String(error?.name || 'Error'), usingLastAnswer: Object.keys(this.values).length > 0 }));
      this.failing = true;
    }
  }
}import { logger } from '../services/logger.js';

