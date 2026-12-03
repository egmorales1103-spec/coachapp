import { describe, expect, it } from 'vitest';
import {
  allowedNextStages,
  CONTACT_STAGES,
  type ContactStage,
  canChangeStage,
  isContactStage,
  STAGE_CHANGE_REASONS,
  STAGE_TRANSITIONS,
  type StageChangeReason,
} from '../src/shared/rules';

type Cell = '-' | 'M' | 'C' | 'X' | 'E';

const STAGE_ORDER: readonly ContactStage[] = [
  'lead',
  'contactado',
  'negociando',
  'cliente',
  'ex_cliente',
  'perdido',
];

const TABLE_FROM_TASK_SHEET: Record<ContactStage, readonly Cell[]> = {
  lead: ['-', 'M', 'M', 'C', 'X', 'M'],
  contactado: ['M', '-', 'M', 'C', 'X', 'M'],
  negociando: ['M', 'M', '-', 'C', 'X', 'M'],
  cliente: ['X', 'X', 'X', '-', 'E', 'X'],
  ex_cliente: ['X', 'M', 'M', 'X', '-', 'X'],
  perdido: ['X', 'M', 'M', 'X', 'X', '-'],
};

const REASON_OF_CELL: Record<Cell, StageChangeReason | null> = {
  '-': null,
  X: null,
  M: 'manual',
  C: 'conversion',
  E: 'membership-closed',
};

const expectedReason = (from: ContactStage, to: ContactStage) =>
  REASON_OF_CELL[TABLE_FROM_TASK_SHEET[from][STAGE_ORDER.indexOf(to)] as Cell];

const combinations = CONTACT_STAGES.flatMap((from) =>
  CONTACT_STAGES.flatMap((to) => STAGE_CHANGE_REASONS.map((reason) => [from, to, reason] as const)),
);

const errorCodeOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? null : result.errors?.[0]?.code;

describe('canChangeStage: tabla 6 × 6 × motivos', () => {
  it('las etapas de la tabla son las de la regla', () => {
    expect([...CONTACT_STAGES].sort()).toEqual([...STAGE_ORDER].sort());
  });

  it('recorre las 108 combinaciones', () => {
    expect(combinations).toHaveLength(6 * 6 * 3);
  });

  it.each(combinations)('%s → %s con motivo %s coincide con la ficha', (from, to, reason) => {
    const allowed = expectedReason(from, to) === reason;
    expect(canChangeStage(from, to, reason).ok).toBe(allowed);
  });

  it('la tabla exportada coincide celda por celda con la de la ficha', () => {
    for (const from of CONTACT_STAGES) {
      for (const to of CONTACT_STAGES) {
        expect(STAGE_TRANSITIONS[from][to] ?? null).toBe(expectedReason(from, to));
      }
    }
  });
});

describe('canChangeStage: mensajes', () => {
  it('a la misma etapa se rechaza', () => {
    for (const stage of CONTACT_STAGES) {
      for (const reason of STAGE_CHANGE_REASONS) {
        expect(errorCodeOf(canChangeStage(stage, stage, reason))).toBe('stage-unchanged');
      }
    }
  });

  it.each(['lead', 'contactado', 'negociando'] as const)(
    '%s → cliente manual explica que se hace al convertir',
    (from) => {
      expect(canChangeStage(from, 'cliente', 'manual')).toEqual({
        ok: false,
        errors: [
          {
            code: 'stage-requires-conversion',
            message: 'Para pasar a cliente hay que convertirlo y crear su membresía.',
          },
        ],
      });
    },
  );

  it('cliente → ex_cliente manual explica que ocurre al cerrar la membresía', () => {
    expect(errorCodeOf(canChangeStage('cliente', 'ex_cliente', 'manual'))).toBe(
      'stage-requires-membership-closed',
    );
  });

  it.each([
    ['perdido', 'lead'],
    ['perdido', 'cliente'],
    ['ex_cliente', 'lead'],
    ['ex_cliente', 'cliente'],
  ] as const)('%s → %s pide reingresar', (from, to) => {
    expect(errorCodeOf(canChangeStage(from, to, 'manual'))).toBe('stage-reentry-required');
  });

  it.each(['cliente', 'ex_cliente'] as const)(
    '%s → perdido explica que no pasa a perdido',
    (from) => {
      expect(canChangeStage(from, 'perdido', 'manual')).toEqual({
        ok: false,
        errors: [
          {
            code: 'stage-client-cannot-be-lost',
            message: 'Un cliente o ex cliente no pasa a perdido.',
          },
        ],
      });
    },
  );

  it.each([
    ['cliente', 'lead'],
    ['cliente', 'negociando'],
  ] as const)('%s → %s no está permitido', (from, to) => {
    expect(errorCodeOf(canChangeStage(from, to, 'manual'))).toBe('stage-change-not-allowed');
  });

  it('los mensajes están en español y no vacíos', () => {
    for (const [from, to, reason] of combinations) {
      const result = canChangeStage(from, to, reason);
      if (!result.ok) expect(result.errors[0]?.message).toMatch(/^[A-ZÁÉÍÓÚÑ].+\.$/u);
    }
  });
});

describe('tabla protegida del prototipo', () => {
  it('una propiedad agregada a Object.prototype no habilita transiciones', () => {
    Object.defineProperty(Object.prototype, 'lead', {
      value: 'manual',
      configurable: true,
      enumerable: false,
      writable: true,
    });
    try {
      expect(Reflect.get(STAGE_TRANSITIONS.perdido, 'lead')).toBe('manual');
      expect(canChangeStage('perdido', 'lead', 'manual').ok).toBe(false);
      expect(allowedNextStages('perdido', 'manual')).toEqual(['contactado', 'negociando']);
    } finally {
      Reflect.deleteProperty(Object.prototype, 'lead');
    }
    expect(Reflect.get({}, 'lead')).toBeUndefined();
  });
});

describe('allowedNextStages', () => {
  it.each(combinations.filter(([from, to]) => from === to))(
    'sale de la misma tabla que canChangeStage (%s, motivo %s)',
    (from, _to, reason) => {
      const expected = CONTACT_STAGES.filter((to) => canChangeStage(from, to, reason).ok);
      expect(allowedNextStages(from, reason)).toEqual(expected);
    },
  );

  it('para movimientos manuales coincide con la ficha', () => {
    expect(allowedNextStages('lead', 'manual')).toEqual(['contactado', 'negociando', 'perdido']);
    expect(allowedNextStages('cliente', 'manual')).toEqual([]);
    expect(allowedNextStages('perdido', 'manual')).toEqual(['contactado', 'negociando']);
    expect(allowedNextStages('ex_cliente', 'manual')).toEqual(['contactado', 'negociando']);
  });
});

describe('isContactStage', () => {
  it.each([...CONTACT_STAGES])('acepta %s', (stage) => {
    expect(isContactStage(stage)).toBe(true);
  });

  it.each([['Lead'], ['ex cliente'], [''], [null], [3], [{}], [undefined]])(
    'rechaza %j',
    (value) => {
      expect(isContactStage(value)).toBe(false);
    },
  );
});
