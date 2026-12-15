type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

export function createTimedCache<T>() {
  let cached: CacheEntry<T> | null = null;

  return async function get(
    loader: () => Promise<T>,
    ttlMs: number
  ): Promise<T> {
    const now = Date.now();

    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const value = await loader();

    cached = {
      value,
      expiresAt: Date.now() + ttlMs,
    };

    return value;
  };
}