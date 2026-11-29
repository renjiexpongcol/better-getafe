const observedAt = new Date().toISOString();
let requests = 0, active = 0, peakActive = 0, completed = 0, durationMs = 0;
export function observeInvocation(res) {
  requests++; active++; peakActive = Math.max(peakActive, active);
  const start = performance.now();
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true; active--; completed++; durationMs += performance.now() - start;
  };
  res.once?.('finish', finish);
  res.once?.('close', finish);
}
export function resourceStatus(pools = null) {
  const memory = process.memoryUsage(), cpu = process.cpuUsage();
  return {
    provider: 'Current function process', status: 'observed', checkedAt: new Date().toISOString(), observedAt,
    reason: 'Instance observations reset on cold start. Monthly billed usage is available in the provider dashboards.',
    measurements: { requests, active, peakActive, completed, meanDurationMs: completed ? Math.round(durationMs / completed) : null,
      rssMiB: Math.round(memory.rss / 1048576), heapUsedMiB: Math.round(memory.heapUsed / 1048576),
      processCpuMs: Math.round((cpu.user + cpu.system) / 1000), pools,
      cacheCounters: Object.fromEntries(['cache_hit','cache_miss','cache_error','cdn_purge_error'].map(key => [key, globalThis.getafeMetrics?.[key] || 0])) },
    links: [
      { label: 'Vercel usage', href: 'https://vercel.com/dashboard/usage' },
      { label: 'Supabase usage', href: 'https://supabase.com/dashboard/org/_/usage' },
      { label: 'Azure storage metrics', href: 'https://portal.azure.com/' },
      { label: 'OpenAI usage', href: 'https://platform.openai.com/usage' },
    ],
  };
}
import { performance } from 'node:perf_hooks';

