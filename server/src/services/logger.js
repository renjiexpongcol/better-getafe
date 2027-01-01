// The one place that decides what reaches the console. LOG_LEVEL chooses how
// much extra detail is written: warn, info, debug or trace. The default is info
// in development and warn in production. Warnings and errors are always written.
//
//   logger.info('event_name', { field })  -> one redacted JSON line
//   logger.info('A readable sentence.')   -> the sentence itself
import { redactText, redactValue } from './diagnostics.js';

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3, trace: 4 };

export function logLevel(env = process.env) {
  const requested = String(env.LOG_LEVEL || '').trim().toLowerCase();
  if (Object.hasOwn(LEVELS, requested)) return requested === 'error' ? 'warn' : requested;
  return env.NODE_ENV === 'production' ? 'warn' : 'info';
}
export const logEnabled = (level, env = process.env) => LEVELS[level] <= LEVELS[logLevel(env)];

function write(severity, event, fields, always = false) {
  if (!always && !logEnabled(severity)) return;
  // Logging must never break the work it describes.
  try {
    const line = fields === undefined ? redactText(event) : JSON.stringify({ severity, event, ...redactValue(fields) });
    console[severity === 'error' || severity === 'warn' ? severity : 'info'](line);
  } catch { /* An unprintable value is not worth a failed request. */ }
}

export const logger = Object.freeze({
  error: (event, fields) => write('error', event, fields),
  warn: (event, fields) => write('warn', event, fields),
  info: (event, fields) => write('info', event, fields),
  debug: (event, fields) => write('debug', event, fields),
  trace: (event, fields) => write('trace', event, fields),
  // Security and operational events that must be on record in production too,
  // such as a new session or a dependency that recovered.
  notice: (event, fields) => write('info', event, fields, true),
});

// A polling worker is busy, then idle, every few seconds. This reports only
// what changed: the first good run, a failure, and the recovery from it.
export function createWorkerStatusLog(name, { log = logger, now = Date.now, repeatMs = 60_000 } = {}) {
  let last = '', outageSince = 0, announced = false, failures = 0;
  let lastFailure = { key: '', at: 0 };
  return ({ state, reason = null, detail = null }) => {
    if (state === 'running') return;
    const current = `${state}:${reason || ''}`;
    if (state === 'degraded') {
      outageSince ||= now();
      failures++;
      const key = `${current}:${detail || ''}`;
      if (key !== lastFailure.key || now() - lastFailure.at >= repeatMs) {
        log.warn(`${name}_unavailable`, { pid: process.pid, code: reason, reason: detail, failures, outage_ms: now() - outageSince });
        lastFailure = { key, at: now() };
        announced = true;
        failures = 0;
      }
      last = current;
      return;
    }
    if (current === last) return;
    last = current;
    if (outageSince && state === 'ready') {
      // A worker that fails and recovers within a minute is counted in the next
      // warning instead of writing a pair of lines each time.
      if (announced) log.notice(`${name}_recovered`, { pid: process.pid, outage_ms: now() - outageSince });
      outageSince = 0;
      announced = false;
      return;
    }
    log[state === 'starting' ? 'debug' : 'info'](`${name}_status`, { pid: process.pid, state, reason });
  };
}
