// @ts-check
/**
 * Fixed window per key, held in memory: enough for one process. Several
 * processes would need a shared store such as Redis.
 *
 * @param {number} limit requests allowed per window
 * @returns {(key: string) => number} 0 if allowed, else seconds to wait
 */
export function createRateLimiter(limit, { windowMs = 60_000, now = Date.now } = {}) {
  const windows = new Map();

  return (key) => {
    const time = now();
    let window = windows.get(key);
    if (!window || time >= window.end) {
      window = { count: 0, end: time + windowMs };
      windows.set(key, window);
    }
    if (window.count >= limit) return Math.ceil((window.end - time) / 1000);
    window.count += 1;
    return 0;
  };
}
