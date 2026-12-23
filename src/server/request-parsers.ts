import { INVITATION_DURATION_HOURS } from '../shared/platform/access';
import {
  ACCESS_THROUGH_PARAMETER,
  type AcknowledgeRequest,
  CONSENT_VERSION,
  type InvitationRequest,
} from '../shared/platform/api';
import {
  field,
  InputError,
  readInstant,
  readInteger,
  readRecord,
  readUuid,
  toResult,
} from '../shared/platform/input';
import type { Result } from '../shared/result';

const HASH_FORMAT = /^[0-9a-f]{64}$/;
const SEQUENCE_FORMAT = /^\d{1,15}$/;
const MAX_KEY_LENGTH = 200;
const INVITATION_DURATION_MS = INVITATION_DURATION_HOURS * 3_600_000;
const CLOCK_TOLERANCE_MS = 5 * 60_000;

export const parseClientId = (input: unknown): Result<string> =>
  toResult(() => readUuid(input, 'Cliente'));

export const parseEnrollmentKey = (input: unknown): Result<string> =>
  toResult(() => {
    const key = field(readRecord(input, 'Inscripción'), 'enrollmentKey');
    if (typeof key !== 'string' || key.length > MAX_KEY_LENGTH) {
      throw new InputError('enrollment-invalid', 'La clave de inscripción no es válida.');
    }
    return key;
  });

export const parseInvitation = (input: unknown, now: Date): Result<InvitationRequest> =>
  toResult(() => {
    const invitation = readRecord(input, 'Invitación');
    const id = readUuid(field(invitation, 'id'), 'Invitación');
    const codeHash = field(invitation, 'codeHash');
    if (typeof codeHash !== 'string' || !HASH_FORMAT.test(codeHash)) {
      throw new InputError('code-hash-invalid', 'Invitación: la huella del código no es válida.');
    }
    const expiresAt = Date.parse(readInstant(field(invitation, 'expiresAt'), 'Vencimiento'));
    const latest = now.getTime() + INVITATION_DURATION_MS;
    if (expiresAt > latest + CLOCK_TOLERANCE_MS) {
      throw new InputError(
        'expiry-too-late',
        `La invitación no puede durar más de ${INVITATION_DURATION_HOURS} horas. Revisá la fecha y hora de tu computadora.`,
      );
    }
    return { id, codeHash, expiresAt: new Date(Math.min(expiresAt, latest)).toISOString() };
  });

export const parseAcknowledge = (input: unknown): Result<AcknowledgeRequest> =>
  toResult(() => ({
    through: readInteger(field(readRecord(input, 'Acuse'), 'through'), {
      label: 'Acuse',
      min: 0,
      max: Number.MAX_SAFE_INTEGER,
    }),
  }));

export const parseAfter = (query: URLSearchParams): Result<number> =>
  toResult(() => {
    const after = query.get('after') ?? '0';
    if (!SEQUENCE_FORMAT.test(after)) {
      throw new InputError('after-invalid', 'El punto de partida de los registros no es válido.');
    }
    return Number(after);
  });

export const parseThrough = (query: URLSearchParams): Result<number> =>
  toResult(() => {
    const values = query.getAll(ACCESS_THROUGH_PARAMETER);
    const [through] = values;
    if (values.length !== 1 || through === undefined || !SEQUENCE_FORMAT.test(through)) {
      throw new InputError(
        'through-invalid',
        'Falta indicar hasta qué registro se bajó, o no es válido.',
      );
    }
    return Number(through);
  });

export const parseConsent = (input: unknown): Result<number> =>
  toResult(() => {
    const version = readInteger(field(readRecord(input, 'Consentimiento'), 'version'), {
      label: 'Versión',
      min: 1,
      max: Number.MAX_SAFE_INTEGER,
    });
    if (version !== CONSENT_VERSION) {
      throw new InputError(
        'consent-outdated',
        'El texto cambió. Actualizá la página, leelo de nuevo y aceptalo.',
      );
    }
    return version;
  });
