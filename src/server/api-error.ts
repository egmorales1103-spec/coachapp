import type { OutgoingHttpHeaders } from 'node:http';
import type { ApiFailure } from '../shared/platform/api';
import type { Result } from '../shared/result';

interface ApiErrorDetails {
  extra?: Readonly<Record<string, number | string>>;
  headers?: OutgoingHttpHeaders;
}

export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: ApiErrorDetails = {},
  ) {
    super(message);
  }

  get body(): ApiFailure {
    return { error: { code: this.code, message: this.message }, ...this.details.extra };
  }
}

export function valueOrBadRequest<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  const [first] = result.errors;
  throw new ApiError(
    400,
    first?.code ?? 'request-invalid',
    first?.message ?? 'La solicitud no es válida.',
  );
}
