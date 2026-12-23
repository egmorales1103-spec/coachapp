import { isIPv6 } from 'node:net';

export interface LimitRule {
  max: number;
  windowMs: number;
}

export interface RateLimiter {
  retryAfterSeconds(address: string, nowMs: number): number | null;
}

const MAX_TRACKED_ADDRESSES = 10_000;
const NETWORK_GROUPS = 4;
const IPV6_GROUPS = 8;

export function addressKey(address: string | undefined): string {
  if (!address) return 'desconocida';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped) return mapped;
  if (!isIPv6(address)) return address;
  const [head = '', tail] = (address.split('%')[0] ?? '').toLowerCase().split('::');
  const start = head ? head.split(':') : [];
  const end = tail ? tail.split(':') : [];
  const gap = tail === undefined ? 0 : Math.max(0, IPV6_GROUPS - start.length - end.length);
  return [...start, ...Array<string>(gap).fill('0'), ...end].slice(0, NETWORK_GROUPS).join(':');
}

export function createRateLimiter({ max, windowMs }: LimitRule): RateLimiter {
  const windows = new Map<string, { count: number; endsAt: number }>();

  const makeRoom = (nowMs: number) => {
    if (windows.size < MAX_TRACKED_ADDRESSES) return;
    for (const [address, { endsAt }] of windows) if (endsAt <= nowMs) windows.delete(address);
    if (windows.size < MAX_TRACKED_ADDRESSES) return;
    const oldest = windows.keys().next();
    if (!oldest.done) windows.delete(oldest.value);
  };

  return {
    retryAfterSeconds: (address, nowMs) => {
      const current = windows.get(address);
      if (!current || current.endsAt <= nowMs) {
        windows.delete(address);
        makeRoom(nowMs);
        windows.set(address, { count: 1, endsAt: nowMs + windowMs });
        return null;
      }
      current.count += 1;
      return current.count > max ? Math.ceil((current.endsAt - nowMs) / 1000) : null;
    },
  };
}
