import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateMissingCharges } from '../src/main/charge-generation/generate';
import { payChargeHandler } from '../src/main/charges/handlers';
import { becomeFormerClientHandler, createContactHandler } from '../src/main/contacts/handlers';
import type { AppDatabase } from '../src/main/db/open';
import { closeMembershipHandler, previewCloseHandler } from '../src/main/memberships/closing';
import {
  convertToClientHandler,
  listMembershipsForContactHandler,
  previewConversionHandler,
} from '../src/main/memberships/handlers';
import { createPlanHandler } from '../src/main/plans/handlers';
import type { Result } from '../src/shared/result';
import type { IsoDate } from '../src/shared/rules';
import { validateClosingDate } from '../src/shared/rules';
import { openTestDatabase } from './support/test-database';

const TODAY = '2026-12-08';
const PRICE = 2_500_000;
const REASON = 'Cerró la membresía el 30 nov';

let opened: AppDatabase[];
let seeded = 0;

const open = (): AppDatabase => {
  const db = openTestDatabase();
  opened.push(db);
  return db;
};

const codesOf = (result: Result<unknown>) =>
  result.ok ? [] : result.errors.map((error) => error.code);

const must = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(`falló la preparación: ${codesOf(result).join()}`);
  return result.value;
};

interface Seeded {
  contactId: number;
  membershipId: number;
  chargeIds: number[];
}

const seedMembership = (db: AppDatabase, startOn = '2026-09-15'): Seeded => {
  seeded += 1;
  const contact = must(createContactHandler(db, { name: `Persona ${seeded}` }, () => '2026-08-01'));
  db.prepare("UPDATE contacts SET stage = 'negociando' WHERE id = ?").run(contact.id);
  const plan = must(
    createPlanHandler(
      db,
      { name: `Mensual ${seeded}`, amountCents: PRICE, currency: 'CRC' },
      () => '2026-08-01',
    ),
  );
  const draft = { contactId: contact.id, planId: plan.id, startOn };
  const previewed = must(previewConversionHandler(db, draft, () => TODAY));
  const converted = must(
    convertToClientHandler(
      db,
      { ...draft, expectedChargeCount: previewed.chargeCount },
      () => TODAY,
    ),
  );
  return {
    contactId: contact.id,
    membershipId: converted.membership.id,
    chargeIds: converted.charges.map((charge) => charge.id),
  };
};

const addSecondActiveMembership = (db: AppDatabase, contactId: number): number => {
  const plan = must(
    createPlanHandler(db, { name: 'Otro plan', amountCents: PRICE, currency: 'CRC' }, () => TODAY),
  );
  return db
    .prepare(
      "INSERT INTO memberships (contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on) VALUES (?, ?, '2026-11-01', 1, ?, 'CRC', ?) RETURNING id",
    )
    .pluck()
    .get(contactId, plan.id, PRICE, TODAY) as number;
};

const closeInput = (db: AppDatabase, membershipId: number, extra: object = {}) => ({
  membershipId,
  closedOn: TODAY,
  voidChargeIds: [],
  becomeFormerClient: false,
  expectedPosteriorChargeIds: db
    .prepare('SELECT id FROM charges WHERE membership_id = ? AND due_on > ? ORDER BY id')
    .pluck()
    .all(membershipId, TODAY),
  ...extra,
});

const preview = (db: AppDatabase, input: object, today = TODAY) =>
  previewCloseHandler(db, input, () => today);

const close = (db: AppDatabase, input: object, today = TODAY) =>
  closeMembershipHandler(db, input, () => today);

const snapshot = (db: AppDatabase) => ({
  memberships: db.prepare('SELECT * FROM memberships ORDER BY id').all(),
  charges: db.prepare('SELECT * FROM charges ORDER BY id').all(),
  events: db.prepare('SELECT * FROM charge_events ORDER BY id').all(),
  contacts: db.prepare('SELECT * FROM contacts ORDER BY id').all(),
  stageChanges: db.prepare('SELECT * FROM contact_stage_changes ORDER BY id').all(),
});

const chargeOf = (db: AppDatabase, period: string, membershipId: number) =>
  db
    .prepare('SELECT * FROM charges WHERE membership_id = ? AND period = ?')
    .get(membershipId, period) as { id: number; voided_on: string | null; paid_on: string | null };

const stageOf = (db: AppDatabase, contactId: number) =>
  db.prepare('SELECT stage FROM contacts WHERE id = ?').pluck().get(contactId) as string;

const failStatementsWith = (db: AppDatabase, pattern: RegExp, code: string) => {
  const originalPrepare = db.prepare.bind(db);
  vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
    if (pattern.test(sql)) throw new Database.SqliteError('fallo simulado', code);
    return originalPrepare(sql);
  });
};

beforeEach(() => {
  opened = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
});

describe('validateClosingDate', () => {
  const today = TODAY as IsoDate;

  it.each([
    ['hoy', TODAY],
    ['una fecha pasada', '2026-11-30'],
    ['una fecha anterior al inicio de la membresía', '2000-01-01'],
  ])('acepta %s', (_label, value) => {
    expect(validateClosingDate(value, today)).toEqual({ ok: true, value });
  });

  it.each<[string, unknown, string]>([
    ['faltante', undefined, 'closed-on-required'],
    ['nula', null, 'closed-on-required'],
    ['vacía', '', 'closed-on-required'],
    ['mal formada', '8/12/2026', 'date-format'],
    ['de otro tipo', 20261208, 'date-format'],
    ['inexistente', '2026-02-30', 'date-invalid'],
    ['anterior a 2000', '1999-12-31', 'date-out-of-range'],
    ['de mañana', '2026-12-09', 'closed-on-future'],
  ])('rechaza una fecha %s', (_label, value, code) => {
    const result = validateClosingDate(value, today);
    expect(!result.ok && result.errors[0]?.code).toBe(code);
  });
});

describe('vista previa del cierre', () => {
  it('lista los posteriores y la deuda, sin escribir nada', () => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db);
    const before = snapshot(db);
    const result = preview(db, { membershipId, closedOn: TODAY });
    expect(must(result).posteriorCharges.map((c) => c.id)).toEqual([chargeIds[3]]);
    expect(must(result).posteriorCharges[0]?.status).toBe('pendiente');
    expect(must(result).generatedCharges).toEqual([]);
    expect(must(result).debt).toEqual({
      chargeCount: 3,
      total: { amountCents: 3 * PRICE, currency: 'CRC' },
    });
    expect(must(result).asksFormerClient).toBe(true);
    expect(snapshot(db)).toEqual(before);
  });

  it('con fecha pasada, diciembre es posterior y noviembre no', () => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db);
    const result = preview(db, { membershipId, closedOn: '2026-11-30' });
    expect(must(result).posteriorCharges.map((c) => c.id)).toEqual([chargeIds[3]]);
    expect(must(result).debt.chargeCount).toBe(3);
  });

  it('cerrar el mismo día de la fecha límite no deja ese cobro como posterior', () => {
    const db = open();
    const { membershipId } = seedMembership(db);
    const result = preview(db, { membershipId, closedOn: '2026-12-15' }, '2026-12-15');
    expect(must(result).posteriorCharges).toEqual([]);
    expect(must(result).debt.chargeCount).toBe(4);
  });

  it('con membresía que vence el 31, noviembre vence el 30 y el cierre del 30 no lo deja posterior', () => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db, '2026-08-31');
    expect(chargeIds).toHaveLength(4);
    const closingNov30 = preview(db, { membershipId, closedOn: '2026-11-30' });
    expect(must(closingNov30).posteriorCharges).toEqual([]);
    const closingNov29 = preview(db, { membershipId, closedOn: '2026-11-29' });
    expect(must(closingNov29).posteriorCharges.map((c) => c.id)).toEqual([chargeIds[3]]);
  });

  it('muestra como generados los cobros omitidos hasta el cierre y no los de después', () => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db);
    db.prepare('DELETE FROM charges WHERE id IN (?, ?)').run(chargeIds[1], chargeIds[3]);
    const result = preview(db, { membershipId, closedOn: TODAY });
    expect(must(result).generatedCharges.map((c) => c.period)).toEqual(['2026-10']);
    expect(must(result).debt.chargeCount).toBe(3);
  });

  it('pregunta por ex cliente solo con la última membresía activa de un cliente', () => {
    const db = open();
    const first = seedMembership(db);
    expect(
      must(preview(db, { membershipId: first.membershipId, closedOn: TODAY })).asksFormerClient,
    ).toBe(true);
    const second = { membershipId: addSecondActiveMembership(db, first.contactId) };
    expect(
      must(preview(db, { membershipId: first.membershipId, closedOn: TODAY })).asksFormerClient,
    ).toBe(false);
    expect(
      must(preview(db, { membershipId: second.membershipId, closedOn: TODAY })).asksFormerClient,
    ).toBe(false);
  });

  it.each<[string, object, string]>([
    ['sin id', { closedOn: TODAY }, 'membership-id-invalid'],
    ['con id inválido', { membershipId: -1, closedOn: TODAY }, 'membership-id-invalid'],
    ['con id inexistente', { membershipId: 999, closedOn: TODAY }, 'membership-not-found'],
    ['sin fecha', { membershipId: 1 }, 'closed-on-required'],
    ['con fecha de mañana', { membershipId: 1, closedOn: '2026-12-09' }, 'closed-on-future'],
    ['con fecha inexistente', { membershipId: 1, closedOn: '2026-02-30' }, 'date-invalid'],
  ])('rechaza el pedido %s', (_label, input, code) => {
    const db = open();
    seedMembership(db);
    expect(codesOf(preview(db, input))).toContain(code);
  });

  it('rechaza una membresía ya cerrada', () => {
    const db = open();
    const { membershipId } = seedMembership(db);
    must(close(db, closeInput(db, membershipId, { expectedPosteriorChargeIds: [4] })));
    expect(codesOf(preview(db, { membershipId, closedOn: TODAY }))).toEqual([
      'membership-already-closed',
    ]);
  });

  it('avisa si la base falla', () => {
    const db = open();
    const { membershipId } = seedMembership(db);
    failStatementsWith(db, /FROM memberships/, 'SQLITE_BUSY');
    expect(codesOf(preview(db, { membershipId, closedOn: TODAY }))).toEqual([
      'closing-preview-failed',
    ]);
  });
});

describe('cierre de la membresía', () => {
  it('cierra, anula el posterior con motivo y deja los demás como están', () => {
    const db = open();
    const { membershipId, chargeIds, contactId } = seedMembership(db);
    const decemberId = chargeIds[3] as number;
    const result = close(
      db,
      closeInput(db, membershipId, {
        voidChargeIds: [decemberId],
        voidReason: REASON,
        expectedPosteriorChargeIds: [decemberId],
      }),
    );
    expect(must(result).membership.closed_on).toBe(TODAY);
    expect(must(result).voidedCharges).toMatchObject([{ id: decemberId, status: 'anulado' }]);
    expect(must(result).generatedCharges).toEqual([]);
    expect(chargeOf(db, '2026-12', membershipId).voided_on).toBe(TODAY);
    for (const period of ['2026-09', '2026-10', '2026-11']) {
      expect(chargeOf(db, period, membershipId).voided_on).toBeNull();
    }
    expect(db.prepare('SELECT kind, reason FROM charge_events').all()).toEqual([
      { kind: 'charge_voided', reason: REASON },
    ]);
    expect(stageOf(db, contactId)).toBe('cliente');
  });

  it('sin anular nada, los posteriores siguen sin pagar', () => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db);
    const result = close(
      db,
      closeInput(db, membershipId, { expectedPosteriorChargeIds: [chargeIds[3]] }),
    );
    expect(result.ok).toBe(true);
    expect(chargeOf(db, '2026-12', membershipId).voided_on).toBeNull();
    expect(db.prepare('SELECT COUNT(*) FROM charge_events').pluck().get()).toBe(0);
  });

  it('cerrar antes del inicio deja los cobros existentes como posteriores', () => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db, '2026-12-12');
    const previewed = preview(db, { membershipId, closedOn: TODAY });
    expect(must(previewed).posteriorCharges.map((c) => c.id)).toEqual(chargeIds);
    const result = close(
      db,
      closeInput(db, membershipId, {
        voidChargeIds: chargeIds,
        voidReason: REASON,
        expectedPosteriorChargeIds: chargeIds,
      }),
    );
    expect(must(result).membership.closed_on).toBe(TODAY);
    expect(must(result).voidedCharges).toHaveLength(1);
  });

  it('genera los cobros omitidos hasta el cierre y no crea los que vencen después', () => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db);
    db.prepare('DELETE FROM charges WHERE id IN (?, ?)').run(chargeIds[1], chargeIds[3]);
    const result = close(db, closeInput(db, membershipId));
    expect(must(result).generatedCharges).toMatchObject([
      { period: '2026-10', due_on: '2026-10-15', amount_cents: PRICE, created_on: TODAY },
    ]);
    expect(db.prepare('SELECT COUNT(*) FROM charges').pluck().get()).toBe(3);
  });

  it('pasa a ex cliente con historial membership-closed cuando se pide', () => {
    const db = open();
    const { membershipId, contactId } = seedMembership(db);
    const result = close(db, closeInput(db, membershipId, { becomeFormerClient: true }));
    expect(must(result).contact).toMatchObject({ id: contactId, stage: 'ex_cliente' });
    expect(
      db
        .prepare(
          "SELECT from_stage, to_stage, changed_on FROM contact_stage_changes WHERE to_stage = 'ex_cliente'",
        )
        .all(),
    ).toEqual([{ from_stage: 'cliente', to_stage: 'ex_cliente', changed_on: TODAY }]);
  });

  it('con becomeFormerClient falso sigue en cliente y después puede pasar a ex cliente', () => {
    const db = open();
    const { membershipId, contactId } = seedMembership(db);
    must(close(db, closeInput(db, membershipId)));
    expect(stageOf(db, contactId)).toBe('cliente');
    const result = becomeFormerClientHandler(db, { contactId }, () => TODAY);
    expect(must(result)).toMatchObject({ id: contactId, stage: 'ex_cliente' });
    expect(stageOf(db, contactId)).toBe('ex_cliente');
  });

  it('después de cerrar, la generación de días posteriores no crea cobros para esa membresía', () => {
    const db = open();
    const { membershipId } = seedMembership(db);
    must(close(db, closeInput(db, membershipId)));
    const chargesBefore = db.prepare('SELECT COUNT(*) FROM charges').pluck().get();
    const report = generateMissingCharges(db, () => '2027-03-01');
    expect(report.generated).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) FROM charges').pluck().get()).toBe(chargesBefore);
  });

  it('con una membresía cerrada del mismo plan, la conversión puede crear otra con el mismo plan', () => {
    const db = open();
    const { membershipId, contactId } = seedMembership(db);
    must(close(db, closeInput(db, membershipId, { becomeFormerClient: true })));
    db.prepare("UPDATE contacts SET stage = 'negociando' WHERE id = ?").run(contactId);
    const planId = db.prepare('SELECT plan_id FROM memberships').pluck().get() as number;
    const again = convertToClientHandler(
      db,
      { contactId, planId, startOn: '2026-12-10', expectedChargeCount: 1 },
      () => TODAY,
    );
    expect(again.ok).toBe(true);
  });

  it('la deuda de la membresía cerrada sigue en el listado y se puede pagar', () => {
    const db = open();
    const { membershipId, contactId, chargeIds } = seedMembership(db);
    must(close(db, closeInput(db, membershipId, { expectedPosteriorChargeIds: [chargeIds[3]] })));
    const listed = must(listMembershipsForContactHandler(db, { contactId }, () => TODAY));
    expect(listed.memberships[0]?.closed_on).toBe(TODAY);
    expect(listed.memberships[0]?.charges.map((c) => c.status).sort()).toEqual([
      'pendiente',
      'vencido',
      'vencido',
      'vencido',
    ]);
    const paid = payChargeHandler(db, { chargeId: chargeIds[0], paidOn: TODAY }, () => TODAY);
    expect(must(paid).status).toBe('pagado');
  });
});

describe('cierre con datos inválidos: no se guarda nada', () => {
  const expectCode = (result: Result<unknown>, code: string) => {
    expect(codesOf(result)).toContain(code);
  };

  it('rechaza cerrar dos veces y no anula nada más', () => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db);
    const input = closeInput(db, membershipId, {
      voidChargeIds: [chargeIds[3]],
      voidReason: REASON,
      expectedPosteriorChargeIds: [chargeIds[3]],
    });
    must(close(db, input));
    const before = snapshot(db);
    expectCode(close(db, input), 'membership-already-closed');
    expect(snapshot(db)).toEqual(before);
  });

  it.each<[string, (ids: number[], other: number[]) => object, string]>([
    [
      'un cobro anterior al cierre',
      (ids) => ({ voidChargeIds: [ids[2]] }),
      'void-charge-not-allowed',
    ],
    [
      'un cobro de otra membresía',
      (_ids, other) => ({ voidChargeIds: [other[3]] }),
      'void-charge-not-allowed',
    ],
    ['un cobro inexistente', () => ({ voidChargeIds: [9999] }), 'void-charge-not-allowed'],
    ['un id repetido', (ids) => ({ voidChargeIds: [ids[3], ids[3]] }), 'void-charge-ids-invalid'],
    ['ids no enteros', () => ({ voidChargeIds: [1.5] }), 'void-charge-ids-invalid'],
    ['una lista que no es lista', () => ({ voidChargeIds: 'x' }), 'void-charge-ids-invalid'],
    ['sin motivo', () => ({ voidReason: undefined }), 'reason-required'],
    ['con motivo en blanco', () => ({ voidReason: '   ' }), 'reason-required'],
    ['con motivo largo', () => ({ voidReason: 'a'.repeat(201) }), 'reason-too-long'],
  ])('rechaza anular %s', (_label, build, code) => {
    const db = open();
    const mine = seedMembership(db);
    const other = seedMembership(db);
    const input = closeInput(db, mine.membershipId, {
      voidChargeIds: [mine.chargeIds[3]],
      voidReason: REASON,
      expectedPosteriorChargeIds: [mine.chargeIds[3]],
      ...build(mine.chargeIds, other.chargeIds),
    });
    const before = snapshot(db);
    expectCode(close(db, input), code);
    expect(snapshot(db)).toEqual(before);
  });

  it('rechaza anular un posterior pagado o ya anulado', () => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db, '2026-12-12');
    const base = {
      voidChargeIds: chargeIds,
      voidReason: REASON,
      expectedPosteriorChargeIds: chargeIds,
    };
    must(payChargeHandler(db, { chargeId: chargeIds[0], paidOn: TODAY }, () => TODAY));
    const before = snapshot(db);
    expectCode(close(db, closeInput(db, membershipId, base)), 'void-charge-not-allowed');
    expect(snapshot(db)).toEqual(before);
    db.prepare("UPDATE charges SET paid_on = NULL, voided_on = '2026-12-01' WHERE id = ?").run(
      chargeIds[0],
    );
    const voidedBefore = snapshot(db);
    expectCode(close(db, closeInput(db, membershipId, base)), 'void-charge-not-allowed');
    expect(snapshot(db)).toEqual(voidedBefore);
  });

  it.each<[string, object, string]>([
    ['fecha faltante', { closedOn: undefined }, 'closed-on-required'],
    ['fecha de mañana', { closedOn: '2026-12-09' }, 'closed-on-future'],
    ['fecha mal formada', { closedOn: '2026/12/08' }, 'date-format'],
    ['id inválido', { membershipId: 0 }, 'membership-id-invalid'],
    ['membresía inexistente', { membershipId: 999 }, 'membership-not-found'],
    [
      'becomeFormerClient que no es booleano',
      { becomeFormerClient: 'si' },
      'become-former-client-invalid',
    ],
    [
      'sin lista de posteriores',
      { expectedPosteriorChargeIds: undefined },
      'expected-posterior-invalid',
    ],
    [
      'posteriores distintos de la vista previa',
      { expectedPosteriorChargeIds: [] },
      'posterior-charges-changed',
    ],
  ])('rechaza %s', (_label, extra, code) => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db);
    const before = snapshot(db);
    const input = closeInput(db, membershipId, {
      expectedPosteriorChargeIds: [chargeIds[3]],
      ...extra,
    });
    expectCode(close(db, input), code);
    expect(snapshot(db)).toEqual(before);
  });

  it('detecta un posterior nuevo entre la vista previa y la confirmación', () => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db);
    const previewed = preview(db, { membershipId, closedOn: TODAY });
    const expected = must(previewed).posteriorCharges.map((c) => c.id);
    db.prepare(
      "INSERT INTO charges (membership_id, period, due_on, amount_cents, currency, created_on) VALUES (?, '2027-01', '2027-01-15', ?, 'CRC', ?)",
    ).run(membershipId, PRICE, TODAY);
    const before = snapshot(db);
    const result = close(
      db,
      closeInput(db, membershipId, { expectedPosteriorChargeIds: expected }),
    );
    expect(codesOf(result)).toEqual(['posterior-charges-changed']);
    expect(expected).toEqual([chargeIds[3]]);
    expect(snapshot(db)).toEqual(before);
  });

  it('rechaza pasar a ex cliente con otra membresía activa', () => {
    const db = open();
    const first = seedMembership(db);
    addSecondActiveMembership(db, first.contactId);
    const before = snapshot(db);
    const result = close(
      db,
      closeInput(db, first.membershipId, {
        becomeFormerClient: true,
        expectedPosteriorChargeIds: [first.chargeIds[3]],
      }),
    );
    expect(codesOf(result)).toEqual(['former-client-not-allowed']);
    expect(snapshot(db)).toEqual(before);
  });

  it('rechaza pasar a ex cliente si el contacto no está en cliente', () => {
    const db = open();
    const { membershipId, contactId, chargeIds } = seedMembership(db);
    db.prepare("UPDATE contacts SET stage = 'negociando' WHERE id = ?").run(contactId);
    const before = snapshot(db);
    const result = close(
      db,
      closeInput(db, membershipId, {
        becomeFormerClient: true,
        expectedPosteriorChargeIds: [chargeIds[3]],
      }),
    );
    expect(codesOf(result)).toEqual(['former-client-not-allowed']);
    expect(snapshot(db)).toEqual(before);
  });
});

describe('contacts:becomeFormerClient', () => {
  it.each<[string, (db: AppDatabase, s: Seeded) => object, string]>([
    [
      'con una membresía activa',
      (_db, s) => ({ contactId: s.contactId }),
      'former-client-not-allowed',
    ],
    ['con id inválido', () => ({ contactId: 'x' }), 'contact-id-invalid'],
    ['con contacto inexistente', () => ({ contactId: 999 }), 'contact-not-found'],
  ])('rechaza %s', (_label, build, code) => {
    const db = open();
    const seededMembership = seedMembership(db);
    const before = snapshot(db);
    const result = becomeFormerClientHandler(db, build(db, seededMembership), () => TODAY);
    expect(codesOf(result)).toEqual([code]);
    expect(snapshot(db)).toEqual(before);
  });

  it('rechaza si el contacto no está en cliente', () => {
    const db = open();
    const created = must(createContactHandler(db, { name: 'Sin membresía' }, () => TODAY));
    const result = becomeFormerClientHandler(db, { contactId: created.id }, () => TODAY);
    expect(codesOf(result)).toEqual(['former-client-not-allowed']);
  });
});

describe('falla de disco o archivo bloqueado', () => {
  it.each(['SQLITE_FULL', 'SQLITE_BUSY'])(
    'con %s al cerrar, la membresía sigue activa y nada cambia',
    (code) => {
      const db = open();
      const { membershipId, chargeIds } = seedMembership(db);
      db.prepare('DELETE FROM charges WHERE id = ?').run(chargeIds[1]);
      const before = snapshot(db);
      failStatementsWith(db, /UPDATE memberships SET closed_on/, code);
      const result = close(
        db,
        closeInput(db, membershipId, {
          voidChargeIds: [chargeIds[3]],
          voidReason: REASON,
          becomeFormerClient: true,
          expectedPosteriorChargeIds: [chargeIds[3]],
        }),
      );
      vi.restoreAllMocks();
      expect(codesOf(result)).toEqual(['closing-failed']);
      expect(snapshot(db)).toEqual(before);
    },
  );

  it('si falla al cambiar la etapa, se deshace el cierre, los cobros generados y las anulaciones', () => {
    const db = open();
    const { membershipId, chargeIds, contactId } = seedMembership(db);
    db.prepare('DELETE FROM charges WHERE id = ?').run(chargeIds[1]);
    const before = snapshot(db);
    failStatementsWith(db, /UPDATE contacts SET stage/, 'SQLITE_FULL');
    const result = close(
      db,
      closeInput(db, membershipId, {
        voidChargeIds: [chargeIds[3]],
        voidReason: REASON,
        becomeFormerClient: true,
        expectedPosteriorChargeIds: [chargeIds[3]],
      }),
    );
    vi.restoreAllMocks();
    expect(codesOf(result)).toEqual(['closing-failed']);
    expect(snapshot(db)).toEqual(before);
    expect(stageOf(db, contactId)).toBe('cliente');
  });

  it('el mensaje de error no incluye nombres ni montos', () => {
    const db = open();
    const { membershipId, chargeIds } = seedMembership(db);
    failStatementsWith(db, /UPDATE memberships SET closed_on/, 'SQLITE_FULL');
    const result = close(
      db,
      closeInput(db, membershipId, { expectedPosteriorChargeIds: [chargeIds[3]] }),
    );
    expect(JSON.stringify(result)).not.toMatch(/Persona|2500000/);
  });
});
