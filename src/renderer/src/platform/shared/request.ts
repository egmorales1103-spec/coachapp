import type { Result } from '../../../../shared/result';

export type Outcome<T> =
  | { ok: true; value: T }
  | { ok: false; message: string; code: string | null };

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
    if (result.ok) return result;
    const [error] = result.errors;
    return { ok: false, message: error?.message ?? fallback, code: error?.code ?? null };
  } catch {
    return { ok: false, message: fallback, code: null };
  }
}

export const loadFrom = <T>(outcome: Outcome<T>): Load<T> =>
  outcome.ok
    ? { status: 'loaded', value: outcome.value }
    : { status: 'failed', message: outcome.message };
