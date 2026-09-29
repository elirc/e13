import { AppError } from "@/lib/errors";

type Bucket = {
  count: number;
  resetAt: number;
};

const globalStore = globalThis as {
  rateLimitStore?: Map<string, Bucket>;
};

const store = globalStore.rateLimitStore ?? new Map<string, Bucket>();

if (!globalStore.rateLimitStore) {
  globalStore.rateLimitStore = store;
}

export function assertRateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const bucket = store.get(key);

  if (!bucket || bucket.resetAt <= now) {
    store.set(key, {
      count: 1,
      resetAt: now + windowMs,
    });
    return;
  }

  if (bucket.count >= limit) {
    throw new AppError("Too many requests. Please slow down and try again.", "RATE_LIMITED", 429);
  }

  bucket.count += 1;
  store.set(key, bucket);
}
