// Bound each HTTP exchange while preserving the complete selection/report.
export function splitStatisticsSelection(body, maximumPoints = 5000) {
  const selection = body.selection || body.dimensions || body.filters;
  if (!selection || !Object.keys(selection).length) return [body];
  const batches = [{ ...selection }];
  const encoder = new TextEncoder();
  for (let index = 0; index < batches.length;) {
    const batch = batches[index];
    const entries = Object.entries(batch).map(([key, values]) => [key, Array.isArray(values) ? values : [values]]);
    const points = entries.reduce((count, [, values]) => count * values.length, 1);
    if (points <= maximumPoints && encoder.encode(JSON.stringify({ ...body, selection: batch })).length <= 60 * 1024) { index++; continue; }
    const largest = entries.filter(([, values]) => values.length > 1).sort((a,b) => b[1].length - a[1].length)[0];
    if (!largest) throw new Error('A selected value is too large to send to the statistics provider.');
    const [key, values] = largest, middle = Math.ceil(values.length / 2);
    batches.splice(index, 1, { ...batch, [key]: values.slice(0,middle) }, { ...batch, [key]: values.slice(middle) });
  }
  return batches.map(selection => ({ ...body, selection }));
}
export function mergeStatisticsResponses(responses) {
  if (responses.length === 1) return responses[0];
  const first = responses[0], data = { ...first.data };
  const key = ['rows','observations','results'].find(key => responses.some(result => Array.isArray(result.data?.[key]) || Array.isArray(result.data?.data?.[key]))) || 'rows';
  const rows = responses.flatMap(result => result.data?.[key] || result.data?.data?.[key] || []);
  const target = !Array.isArray(data[key]) && Array.isArray(data.data?.[key]) ? (data.data = { ...data.data, [key]: rows }) : data;
  target[key] = rows;
  for (const count of ['count','total','totalRows']) if (Object.hasOwn(target, count)) target[count] = rows.length;
  return { ...first, data, cache: responses.every(result => result.cache === 'HIT') ? 'HIT' : 'MISS',
    durationMs: responses.reduce((sum,result) => sum + (Number(result.durationMs) || 0), 0) };
}
