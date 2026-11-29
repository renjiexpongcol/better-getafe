import { AsyncLocalStorage } from 'node:async_hooks';

const scope = new AsyncLocalStorage();
export function withRequestScope(_req, _res, next) { return scope.run(new Map(), next); }
export function requestMemo(key, loader) {
  const entries = scope.getStore();
  if (!entries) return loader();
  if (!entries.has(key)) {
    const pending = Promise.resolve().then(loader).catch(error => { entries.delete(key); throw error; });
    entries.set(key, pending);
  }
  return entries.get(key);
}
