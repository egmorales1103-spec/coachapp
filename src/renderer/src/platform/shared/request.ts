import type { Result } from '../../../../shared/result';

export type Outcome<T> = { ok: true; value: T } | { ok: false; message: string };

export type Load<T> =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; value: T };

export async function request<T>(
  call: () => Promise<Result<T>>,
  fallback: string,
): Promise<Outcome<T>> {
  try {
    const result = await call();
    return result.ok ? result : { ok: false, message: result.errors[0]?.message ?? fallback };
  } catch {
    return { ok: false, message: fallback };
  }
}

export const loadFrom = <T>(outcome: Outcome<T>): Load<T> =>
  outcome.ok
    ? { status: 'loaded', value: outcome.value }
    : { status: 'failed', message: outcome.message };
