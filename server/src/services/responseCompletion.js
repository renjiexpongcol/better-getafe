const pending = new WeakMap();

export function onResponseComplete(response, callback) {
  if (response.writableFinished || response.destroyed) {
    callback();
    return;
  }
  const existing = pending.get(response);
  if (existing) {
    existing.push(callback);
    return;
  }
  const callbacks = [callback];
  pending.set(response, callbacks);
  const complete = () => {
    pending.delete(response);
    response.removeListener('finish', complete);
    response.removeListener('close', complete);
    for (const run of callbacks) run();
  };
  response.once?.('finish', complete);
  response.once?.('close', complete);
}
