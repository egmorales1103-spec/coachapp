// Los errores de estas reglas son valores, no excepciones: un precio con
// decimales o una fecha mal escrita son casos esperados (el coach se
// equivoca al teclear), y el tipo obliga a quien llama a manejarlos.
// Las excepciones quedan para errores de programación.

export interface RuleError {
  code: string;
  message: string; // en español, sin datos personales
}

export type Result<T> = { ok: true; value: T } | { ok: false; errors: RuleError[] };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });

export const fail = (code: string, message: string): Result<never> => ({
  ok: false,
  errors: [{ code, message }],
});
