export interface RuleError {
  code: string;
  message: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; errors: RuleError[] };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });

export const fail = (code: string, message: string): Result<never> => ({
  ok: false,
  errors: [{ code, message }],
});
