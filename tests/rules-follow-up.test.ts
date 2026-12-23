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
    ['nota con solo un unidor de grafemas', { note: '͏' }, 'follow-up-note-empty'],
    ['nota con solo un selector de variante', { note: '️' }, 'follow-up-note-empty'],
    [
      'nota con un unidor de grafemas mezclado con espacios',
      { note: ' ͏ ️ ' },
      'follow-up-note-empty',
    ],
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

describe('validateFollowUpInput: casos raros', () => {
  it.each([
    ['salto de línea', 'línea 1\nlínea 2'],
    ['salto de línea de Windows', 'línea 1\r\nlínea 2'],
  ])('rechaza una nota con %s: la nota es de una sola línea', (_label, note) => {
    expect(errorCodeOf({ note })).toBe('follow-up-note-invalid-characters');
  });

  it('no lee la nota ni la fecha heredadas por prototipo', () => {
    expect(errorCodeOf(Object.create({ dueOn: '2027-03-15', note: 'Heredada' }))).toBe(
      'follow-up-note-not-text',
    );
  });

  it.each([
    '2026-02-29',
    '2026-13-01',
    '2026-00-10',
    '2026-04-31',
    ' 2026-03-01',
    '2026-03-01 ',
    '2026-03-01T00:00:00Z',
    '  ',
    new Date(2026, 2, 1),
    '１９９９-01-01',
  ])('rechaza la fecha %j', (dueOn) => {
    expect(errorCodeOf({ dueOn, note: 'Llamar' })).toBe('follow-up-date-invalid');
  });

  it.each(['2028-02-29', '2026-12-31', '2027-01-01'])('acepta la fecha %s', (dueOn) => {
    expect(validateFollowUpInput({ dueOn, note: 'Llamar' })).toEqual({
      ok: true,
      value: { dueOn, note: 'Llamar' },
    });
  });

  it.each(['1999-12-31', '2101-01-01'])(
    'la fecha de seguimiento %s fuera de rango explica el rango, no que el día no exista',
    (dueOn) => {
      expect(validateFollowUpInput({ dueOn, note: 'Llamar' })).toEqual({
        ok: false,
        errors: [
          {
            code: 'follow-up-date-out-of-range',
            message:
              'La fecha está fuera del rango que acepta la app: el año tiene que estar entre 2000 y 2100.',
          },
        ],
      });
    },
  );
});

describe('isFollowUpOverdue: etapa desconocida', () => {
  it.each(['Perdido', 'cliente ', '', 'archivado'])(
    'la etapa %j no cuenta como atrasado',
    (stage) => {
      expect(isFollowUpOverdue(pending(YESTERDAY), stage as ContactStage, TODAY)).toBe(false);
    },
  );
});
