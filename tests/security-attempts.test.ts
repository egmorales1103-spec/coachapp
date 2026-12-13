import { describe, expect, it, vi } from 'vitest';
import { AttemptLimiter } from '../src/main/security/attempts';
import { fixedSecurityError, SecurityError } from '../src/shared/security';

const wrongPassword = () => new SecurityError('wrong-password', 'x');
const wrongCode = () => new SecurityError('wrong-recovery-code', 'x');

function clock() {
  let current = 1_000_000;
  return {
    now: () => current,
    advanceSeconds: (seconds: number) => {
      current += seconds * 1000;
    },
  };
}

async function fail(limiter: AttemptLimiter, error: () => SecurityError = wrongPassword) {
  await expect(limiter.run(() => Promise.reject(error()))).rejects.toMatchObject({
    code: error().code,
  });
}

describe('AttemptLimiter', () => {
  it('lets four failures in a row go without waiting', async () => {
    const limiter = new AttemptLimiter(clock().now);
    for (let count = 0; count < 4; count += 1) await fail(limiter);
    expect(limiter.waitSeconds()).toBe(0);
  });

  it('waits 30 seconds from the fifth failure and does not try the attempt meanwhile', async () => {
    const time = clock();
    const limiter = new AttemptLimiter(time.now);
    for (let count = 0; count < 5; count += 1) await fail(limiter);
    expect(limiter.waitSeconds()).toBe(30);
    const attempt = vi.fn(() => Promise.resolve('opened'));
    await expect(limiter.run(attempt)).rejects.toMatchObject({
      code: 'too-many-attempts',
      waitSeconds: 30,
    });
    expect(attempt).not.toHaveBeenCalled();
    time.advanceSeconds(30);
    await expect(limiter.run(attempt)).resolves.toBe('opened');
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('doubles the wait up to five minutes', async () => {
    const time = clock();
    const limiter = new AttemptLimiter(time.now);
    const waits: number[] = [];
    for (let count = 0; count < 9; count += 1) {
      await fail(limiter);
      waits.push(limiter.waitSeconds());
      time.advanceSeconds(limiter.waitSeconds());
    }
    expect(waits).toEqual([0, 0, 0, 0, 30, 60, 120, 240, 300]);
  });

  it('counts password and recovery code failures together', async () => {
    const limiter = new AttemptLimiter(clock().now);
    await fail(limiter, wrongPassword);
    await fail(limiter, wrongCode);
    await fail(limiter, wrongPassword);
    await fail(limiter, wrongCode);
    await fail(limiter, wrongPassword);
    expect(limiter.waitSeconds()).toBe(30);
  });

  it('resets the count after a success', async () => {
    const limiter = new AttemptLimiter(clock().now);
    for (let count = 0; count < 4; count += 1) await fail(limiter);
    await limiter.run(() => Promise.resolve('opened'));
    for (let count = 0; count < 4; count += 1) await fail(limiter);
    expect(limiter.waitSeconds()).toBe(0);
  });

  it('does not count errors that are not a wrong secret', async () => {
    const limiter = new AttemptLimiter(clock().now);
    for (let count = 0; count < 10; count += 1) {
      await expect(
        limiter.run(() => Promise.reject(new SecurityError('key-file-damaged', 'x'))),
      ).rejects.toMatchObject({ code: 'key-file-damaged' });
    }
    expect(limiter.waitSeconds()).toBe(0);
  });

  it('does not let 100 parallel calls skip the wait', async () => {
    const limiter = new AttemptLimiter(clock().now);
    const attempt = vi.fn(() => Promise.reject(wrongPassword()));
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, () => limiter.run(attempt)),
    );
    const codes = results.map((result) =>
      result.status === 'rejected' ? (result.reason as SecurityError).code : 'opened',
    );
    expect(attempt).toHaveBeenCalledTimes(5);
    expect(codes.filter((code) => code === 'wrong-password')).toHaveLength(5);
    expect(codes.filter((code) => code === 'too-many-attempts')).toHaveLength(95);
    await expect(limiter.run(() => Promise.resolve('opened'))).rejects.toMatchObject({
      code: 'too-many-attempts',
    });
  });

  it('builds the waiting message with the seconds left', () => {
    expect(fixedSecurityError('too-many-attempts', 45).message).toContain('45 segundos');
  });
});
