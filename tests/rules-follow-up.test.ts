import { describe, expect, it } from 'vitest';
import { FOLLOW_UP_NOTE_MAX_LENGTH as MIGRATION_002_NOTE_MAX_LENGTH } from '../src/main/db/migrations/002-contact-details';
import {
  CONTACT_STAGES,
  type ContactStage,
  FOLLOW_UP_NOTE_INPUT_MAX_LENGTH,
  FOLLOW_UP_NOTE_MAX_LENGTH,
  type IsoDate,
  isFollowUpOverdue,
  validateFollowUpInput,
  validateFollowUpNote,
} from '../src/shared/rules';

const d = (text: string) => text as IsoDate;
const TODAY = d('2027-03-10');
const YESTERDAY = d('2027-03-09');
const TOMORROW = d('2027-03-11');

const pending = (dueOn: IsoDate | null) => ({ due_on: dueOn, done_on: null });

const errorCodeOf = (input: unknown) => {
  const result = validateFollowUpInput(input);
  return result.ok ? null : result.errors[0]?.code;
};

describe('validateFollowUpInput', () => {
  it('acepta fecha y nota, y quita los espacios de los bordes de la nota', () => {
    expect(validateFollowUpInput({ dueOn: '2027-03-15', note: '  Llamar  ' })).toEqual({
      ok: true,
      value: { dueOn: '2027-03-15', note: 'Llamar' },
    });
  });

  it.each([
    ['sin fecha', undefined],
    ['fecha null', null],
    ['fecha vacía', ''],
  ])('acepta %s como seguimiento sin fecha', (_label, dueOn) => {
    expect(validateFollowUpInput({ dueOn, note: 'Escribir' })).toEqual({
      ok: true,
      value: { dueOn: null, note: 'Escribir' },
    });
  });

  it('acepta una fecha pasada', () => {
    expect(validateFollowUpInput({ dueOn: '2020-01-01', note: 'Tarde' }).ok).toBe(true);
  });

  it.each([
    ['inexistente', '2026-02-30'],
    ['con barras', '30/11/2026'],
    ['sin ceros', '2026-1-5'],
    ['número', 20260105],
    ['con hora', '2026-01-05T10:00'],
  ])('rechaza la fecha %s con mensaje claro', (_label, dueOn) => {
    const result = validateFollowUpInput({ dueOn, note: 'Llamar' });
    expect(result).toEqual({
      ok: false,
      errors: [
        {
          code: 'follow-up-date-invalid',
          message:
            'La fecha del seguimiento no es válida. Usá el formato AAAA-MM-DD con un día que exista.',
        },
      ],
    });
  });

  it.each([
    ['entrada null', null, 'follow-up-not-object'],
    ['entrada texto', 'Llamar', 'follow-up-not-object'],
    ['arreglo', [], 'follow-up-not-object'],
    ['sin nota', { dueOn: '2027-03-15' }, 'follow-up-note-not-text'],
    ['nota vacía', { note: '' }, 'follow-up-note-empty'],
    ['nota invisible', { note: ' ​ㅤ ' }, 'follow-up-note-empty'],
    ['nota con control', { note: 'Lla\u0000mar' }, 'follow-up-note-invalid-characters'],
  ])('rechaza %s', (_label, input, code) => {
    expect(errorCodeOf(input)).toBe(code);
  });
});

describe('validateFollowUpNote: largo máximo', () => {
  it('usa el mismo máximo que la migración de T-10', () => {
    expect(FOLLOW_UP_NOTE_MAX_LENGTH).toBe(MIGRATION_002_NOTE_MAX_LENGTH);
  });

  it('acepta exactamente el máximo, contando emojis como un carácter', () => {
    expect(validateFollowUpNote('a'.repeat(FOLLOW_UP_NOTE_MAX_LENGTH)).ok).toBe(true);
    expect(validateFollowUpNote('💪'.repeat(FOLLOW_UP_NOTE_MAX_LENGTH)).ok).toBe(true);
  });

  it.each([
    ['un carácter de más', 'a'.repeat(FOLLOW_UP_NOTE_MAX_LENGTH + 1)],
    ['texto enorme', 'a'.repeat(FOLLOW_UP_NOTE_INPUT_MAX_LENGTH + 1)],
  ])('rechaza %s con mensaje claro', (_label, note) => {
    expect(validateFollowUpNote(note)).toEqual({
      ok: false,
      errors: [
        {
          code: 'follow-up-note-too-long',
          message: `La nota del seguimiento no puede tener más de ${FOLLOW_UP_NOTE_MAX_LENGTH} caracteres.`,
        },
      ],
    });
  });
});

describe('isFollowUpOverdue', () => {
  it('fecha de ayer y contacto negociando: atrasado', () => {
    expect(isFollowUpOverdue(pending(YESTERDAY), 'negociando', TODAY)).toBe(true);
  });

  it('fecha de hoy: no atrasado', () => {
    expect(isFollowUpOverdue(pending(TODAY), 'negociando', TODAY)).toBe(false);
  });

  it('fecha de mañana: no atrasado', () => {
    expect(isFollowUpOverdue(pending(TOMORROW), 'negociando', TODAY)).toBe(false);
  });

  it('fecha de ayer y contacto perdido: no atrasado', () => {
    expect(isFollowUpOverdue(pending(YESTERDAY), 'perdido', TODAY)).toBe(false);
  });

  it('sin fecha: nunca atrasado', () => {
    for (const stage of CONTACT_STAGES) {
      expect(isFollowUpOverdue(pending(null), stage, TODAY)).toBe(false);
    }
  });

  it('ya hecho: no atrasado aunque su fecha haya pasado', () => {
    expect(isFollowUpOverdue({ due_on: YESTERDAY, done_on: TODAY }, 'negociando', TODAY)).toBe(
      false,
    );
  });

  it.each(CONTACT_STAGES.filter((stage) => stage !== 'perdido'))(
    'con fecha vencida, la etapa %s sí cuenta como atrasado',
    (stage: ContactStage) => {
      expect(isFollowUpOverdue(pending(YESTERDAY), stage, TODAY)).toBe(true);
    },
  );

  it('cruza fin de mes y de año comparando el calendario', () => {
    expect(isFollowUpOverdue(pending(d('2026-12-31')), 'lead', d('2027-01-01'))).toBe(true);
    expect(isFollowUpOverdue(pending(d('2027-02-28')), 'lead', d('2027-02-28'))).toBe(false);
  });
});

describe('isFollowUpOverdue sin reloj ni zona horaria', () => {
  it('da el mismo resultado con zonas horarias opuestas', () => {
    const before = process.env.TZ;
    const evaluate = () =>
      [YESTERDAY, TODAY, TOMORROW, null].map((dueOn) =>
        isFollowUpOverdue(pending(dueOn), 'negociando', TODAY),
      );
    try {
      process.env.TZ = 'Pacific/Kiritimati';
      const east = evaluate();
      process.env.TZ = 'Pacific/Pago_Pago';
      const west = evaluate();
      process.env.TZ = 'America/Costa_Rica';
      const local = evaluate();
      expect(east).toEqual([true, false, false, false]);
      expect(west).toEqual(east);
      expect(local).toEqual(east);
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});
