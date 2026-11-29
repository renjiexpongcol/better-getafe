import { waitUntil } from '@vercel/functions';

// Extends this request's lifetime; durable queues remain the source of truth.
export function retainBackgroundTask(task) {
  const settled = Promise.resolve(task).catch(error => {
    const code = /^[A-Z0-9_]{2,48}$/.test(String(error?.code || '')) ? error.code : 'DEPENDENCY_UNAVAILABLE';
    console.warn(JSON.stringify({ event: 'background_task_failed', code }));
  });
  if (process.env.VERCEL === '1') waitUntil(settled);
  return settled;
}
