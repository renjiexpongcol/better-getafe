const isSessionCapacityError = error => error?.code === 'XX000' && /max clients reached in session mode/i.test(error.message || '');

export async function connectWithMigrationRetry(createClient, {
  maxRetries = 3,
  wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
  onRetry = () => {},
} = {}) {
  for (let attempt = 0; ; attempt += 1) {
    const client = createClient();
    try {
      await client.connect();
      return client;
    } catch (error) {
      await client.end().catch(() => {});
      if (!isSessionCapacityError(error) || attempt >= maxRetries) throw error;
      const delay = 500 * (2 ** attempt);
      onRetry({ attempt: attempt + 1, maxRetries, delay });
      await wait(delay);
    }
  }
}
