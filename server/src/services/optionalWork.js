let active = 0;
export async function withOptionalWork(work) {
  const configured = Number(process.env.AI_MAX_CONCURRENT_REQUESTS);
  const limit = Number.isInteger(configured) && configured > 0 ? configured : 3;
  const memoryMiB = Number(process.env.VERCEL_MEMORY_SIZE);
  const memoryPressure = memoryMiB > 0 && process.memoryUsage().rss > memoryMiB * 1048576 * 0.8;
  if (active >= limit || memoryPressure) throw Object.assign(new Error('AI is busy. Please try again shortly.'), { status: 503, code: 'OPTIONAL_WORK_BUSY' });
  active++;
  try { return await work(); } finally { active--; }
}
