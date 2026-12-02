const memory = new Map<string, { expires: number; value: unknown }>();

/** Caché corta: Cache API de Cloudflare (compartida por datacenter) con respaldo en memoria. */
export async function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const hit = memory.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;

  const store = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  const cacheKey = new Request(`https://cache.cleopad.internal/${encodeURIComponent(key)}`);
  if (store) {
    const response = await store.match(cacheKey).catch(() => undefined);
    if (response) {
      const value = (await response.json()) as T;
      memory.set(key, { expires: Date.now() + ttlSeconds * 1000, value });
      return value;
    }
  }

  const value = await load();
  memory.set(key, { expires: Date.now() + ttlSeconds * 1000, value });
  if (store) {
    await store
      .put(cacheKey, new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${ttlSeconds}` } }))
      .catch(() => undefined);
  }
  return value;
}
