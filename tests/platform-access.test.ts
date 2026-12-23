import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { voidChargeHandler } from '../src/main/charges/handlers';
import { createContactHandler, updateContactHandler } from '../src/main/contacts/handlers';
import type { AppDatabase } from '../src/main/db/open';
import { createPlanHandler, deactivatePlanHandler } from '../src/main/plans/handlers';
import {
  inviteClientHandler,
  revokeClientHandler,
  setBillingSharedHandler,
} from '../src/main/platform/access';
import type { PlatformContext } from '../src/main/platform/context';
import { readServerUrl } from '../src/main/platform/context';
import {
  archiveProgramHandler,
  createProgramHandler,
  updateProgramHandler,
} from '../src/main/platform/programs';
import { publishClientHandler, refreshAllPublishedBilling } from '../src/main/platform/publication';
import { getClientSpaceHandler } from '../src/main/platform/queries';
import type { ClientSnapshot } from '../src/shared/platform/snapshot';
import {
  addClients,
  type Clients,
  clientUid,
  codeOf,
  enabledContext,
  giveDiet,
  giveRoutine,
  routineDraft,
  TODAY,
  unwrap,
} from './support/platform-fixtures';
import { openTestDatabase } from './support/test-database';

let db: AppDatabase;
let context: PlatformContext;
let clients: Clients;
const today = () => TODAY;

const spaceOf = (contactId: number) => unwrap(getClientSpaceHandler(context, { contactId }));
const publish = (contactId: number) => publishClientHandler(context, { contactId });
const share = (contactId: number, isShared: boolean) =>
  unwrap(setBillingSharedHandler(context, { contactId, isShared }));
const rowOf = (contactId: number) =>
  db.prepare('SELECT * FROM client_access WHERE contact_id = ?').get(contactId) as {
    uid: string;
    revision: number;
    snapshot: string | null;
  };
const snapshotOf = (contactId: number) =>
  JSON.parse(rowOf(contactId).snapshot ?? 'null') as ClientSnapshot;

beforeEach(() => {
  db = openTestDatabase();
  clients = addClients(db);
  context = enabledContext(db);
});

afterEach(() => {
  db.close();
});

describe('invitar', () => {
  it('devuelve el código una vez y guarda solo su huella por 72 horas', () => {
    const invitation = unwrap(inviteClientHandler(context, { contactId: clients.ana }));
    expect(invitation.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{16}$/);
    expect(invitation.link).toContain('http://127.0.0.1:4310/entrar#codigo=');
    expect(invitation.expiresAt).toBe('2026-12-26T18:00:00.000Z');
    const rows = db.prepare('SELECT * FROM client_invitations').all();
    expect(rows).toMatchObject([
      { code_hash: createHash('sha256').update(invitation.code).digest('hex'), uploaded_at: null },
    ]);
    expect(JSON.stringify(rows)).not.toContain(invitation.code);
    expect(spaceOf(clients.ana)).toMatchObject({
      access: 'invited',
      invitationExpiresAt: invitation.expiresAt,
    });
  });

  it('la nueva reemplaza a la anterior', () => {
    unwrap(inviteClientHandler(context, { contactId: clients.ana }));
    unwrap(inviteClientHandler(context, { contactId: clients.ana }));
    const cancelled = db
      .prepare('SELECT cancelled_at IS NOT NULL FROM client_invitations ORDER BY id')
      .pluck()
      .all();
    expect(cancelled).toEqual([1, 0]);
  });

  it('solo a clientes, y no a un contacto que no existe', () => {
    const lead = unwrap(createContactHandler(db, { name: 'Lead Ficticio' }, today));
    expect(codeOf(inviteClientHandler(context, { contactId: lead.id }))).toBe('contact-not-client');
    expect(codeOf(inviteClientHandler(context, { contactId: 99 }))).toBe('contact-not-found');
    expect(codeOf(inviteClientHandler(context, {}))).toBe('id-invalid');
    expect(db.prepare('SELECT COUNT(*) FROM client_access').pluck().get()).toBe(0);
  });
});

describe('revocar', () => {
  it('limpia la publicación, conserva los programas y volver a invitar da otro identificador', () => {
    giveRoutine(context, clients.ana);
    share(clients.ana, true);
    unwrap(publish(clients.ana));
    const before = rowOf(clients.ana);
    expect(unwrap(revokeClientHandler(context, { contactId: clients.ana }))).toMatchObject({
      access: 'revoked',
      publishedAt: null,
      sharesBilling: false,
      invitationExpiresAt: null,
    });
    unwrap(revokeClientHandler(context, { contactId: clients.ana }));
    expect(spaceOf(clients.ana).routines).toHaveLength(1);
    expect(codeOf(publish(clients.ana))).toBe('access-revoked');
    expect(
      codeOf(setBillingSharedHandler(context, { contactId: clients.ana, isShared: true })),
    ).toBe('access-revoked');
    expect(spaceOf(clients.ana).sharesBilling).toBe(false);
    unwrap(inviteClientHandler(context, { contactId: clients.ana }));
    expect(rowOf(clients.ana)).toMatchObject({ revision: 0, uploaded_revision: 0, snapshot: null });
    expect(rowOf(clients.ana).uid).not.toBe(before.uid);
    expect(db.prepare('SELECT uid, uploaded_at FROM client_revocations').all()).toEqual([
      { uid: before.uid, uploaded_at: null },
    ]);
    expect(publish(clients.ana).ok).toBe(true);
  });

  it('a quien nunca tuvo acceso da un error claro', () => {
    expect(codeOf(revokeClientHandler(context, { contactId: clients.ana }))).toBe(
      'access-not-found',
    );
  });
});

describe('publicar', () => {
  it('sube la revisión solo si cambió algo y avisa de lo que falta publicar', () => {
    const routine = giveRoutine(context, clients.ana);
    expect(spaceOf(clients.ana).hasUnpublishedChanges).toBe(true);
    expect(unwrap(publish(clients.ana))).toMatchObject({
      hasUnpublishedChanges: false,
      isUploaded: false,
    });
    unwrap(publish(clients.ana));
    expect(rowOf(clients.ana).revision).toBe(1);
    unwrap(updateProgramHandler(context, { ...routineDraft('Otra'), id: routine.id }));
    expect(spaceOf(clients.ana).hasUnpublishedChanges).toBe(true);
    unwrap(publish(clients.ana));
    expect(rowOf(clients.ana).revision).toBe(2);
  });

  it('sin nada que publicar, sin nombre del coach o con un programa incompleto da un error claro', () => {
    expect(codeOf(publish(clients.ana))).toBe('nothing-to-publish');
    expect(rowOf(clients.ana)).toBeUndefined();
    const empty = { kind: 'routine', name: 'Vacía', body: { days: [] }, contactId: clients.ana };
    const { id } = unwrap(createProgramHandler(context, empty));
    const incomplete = publish(clients.ana);
    expect(codeOf(incomplete)).toBe('program-incomplete');
    expect(incomplete.ok ? '' : incomplete.errors[0]?.message).toContain('«Vacía»');
    unwrap(archiveProgramHandler(context, { id }));
    giveRoutine(context, clients.ana);
    db.prepare("UPDATE platform_settings SET coach_name = ''").run();
    expect(codeOf(publish(clients.ana))).toBe('coach-name-empty');
  });

  it('quitar todo se puede publicar para que el cliente deje de verlo', () => {
    const { id } = giveRoutine(context, clients.ana);
    unwrap(publish(clients.ana));
    unwrap(archiveProgramHandler(context, { id }));
    unwrap(publish(clients.ana));
    expect(snapshotOf(clients.ana)).toMatchObject({ routines: [], diet: null });
  });

  it('comparte membresía y cobros propios sin anular, solo si el coach lo enciende', () => {
    giveRoutine(context, clients.ana);
    unwrap(publish(clients.ana));
    expect(snapshotOf(clients.ana)).toMatchObject({ memberships: [], charges: [] });
    share(clients.ana, true);
    expect(snapshotOf(clients.ana)).toMatchObject({
      memberships: [{ planName: 'Mensual' }],
      charges: [{ dueOn: TODAY, paidOn: null }],
    });
    const [charge] = snapshotOf(clients.ana).charges;
    unwrap(voidChargeHandler(db, { chargeId: charge?.id, reason: 'Motivo secreto' }, today));
    refreshAllPublishedBilling(context);
    expect(snapshotOf(clients.ana).charges).toEqual([]);
    share(clients.ana, false);
    expect(snapshotOf(clients.ana)).toMatchObject({ memberships: [], charges: [] });
  });

  it('actualiza los planes sin publicar el borrador de la rutina', () => {
    const { id } = giveRoutine(context, clients.ana);
    unwrap(publish(clients.ana));
    unwrap(updateProgramHandler(context, { ...routineDraft('Borrador'), id }));
    const plan = { name: 'Pareja', amountCents: 4_000_000, currency: 'CRC' };
    const { id: planId } = unwrap(createPlanHandler(db, plan, today));
    refreshAllPublishedBilling(context);
    expect(snapshotOf(clients.ana).plans.map(({ name }) => name)).toEqual(['Mensual', 'Pareja']);
    expect(snapshotOf(clients.ana).routines[0]?.name).toBe('Fuerza ficticia');
    unwrap(deactivatePlanHandler(db, { id: planId }, today));
    refreshAllPublishedBilling(context);
    expect(snapshotOf(clients.ana).plans.map(({ name }) => name)).toEqual(['Mensual']);
    const { revision } = rowOf(clients.ana);
    refreshAllPublishedBilling(context);
    expect(rowOf(clients.ana).revision).toBe(revision);
    expect(spaceOf(clients.ana).hasUnpublishedChanges).toBe(true);
  });

  it('nombres largos, marcas de dirección y miles de cobros válidos no impiden publicar', () => {
    const name = `Ana \u202E${'á'.repeat(90)}`;
    unwrap(updateContactHandler(db, { id: clients.ana, name }));
    const plan = { amountCents: 100, currency: 'CRC' };
    for (let index = 0; index < 210; index += 1) {
      unwrap(createPlanHandler(db, { ...plan, name: `Plan ficticio ${index}` }, today));
    }
    const insertMembership = db.prepare(
      "INSERT INTO memberships (contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on, closed_on) VALUES (?, 1, '2010-01-01', 1, 100, 'CRC', '2010-01-01', '2010-01-01')",
    );
    for (let index = 0; index < 210; index += 1) insertMembership.run(clients.ana);
    const membershipId = db
      .prepare('SELECT id FROM memberships WHERE contact_id = ? AND closed_on IS NULL')
      .pluck()
      .get(clients.ana);
    const insertCharge = db.prepare(
      "INSERT INTO charges (membership_id, period, due_on, amount_cents, currency, created_on) VALUES (?, ?, ?, 100, 'CRC', '2010-01-01')",
    );
    for (let index = 0; index < 700; index += 1) {
      const period = `${2027 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
      insertCharge.run(membershipId, period, `${period}-01`);
    }
    giveRoutine(context, clients.ana);
    share(clients.ana, true);
    unwrap(publish(clients.ana));
    const { charges, plans, memberships, clientName } = snapshotOf(clients.ana);
    expect([charges.length, plans.length, memberships.length]).toEqual([600, 200, 200]);
    expect(charges[0]?.dueOn).toBe('2085-04-01');
    expect(clientName).not.toContain('\u202E');
    expect(spaceOf(clients.ana).hasUnpublishedChanges).toBe(false);
  });

  it('lo que no cabe en una petición se rechaza sin cambiar lo publicado', () => {
    giveRoutine(context, clients.ana);
    unwrap(publish(clients.ana));
    const before = rowOf(clients.ana);
    const [day] = routineDraft().body.days;
    const heavy = {
      ...routineDraft(),
      body: {
        days: Array.from({ length: 7 }, () => ({
          ...day,
          id: context.createId(),
          exercises: Array.from({ length: 30 }, () => ({
            ...day?.exercises[0],
            id: context.createId(),
            note: '😀'.repeat(400),
            loadHint: '😀'.repeat(60),
          })),
        })),
      },
    };
    for (let index = 0; index < 4; index += 1) {
      unwrap(createProgramHandler(context, { ...heavy, contactId: clients.ana }));
    }
    expect(codeOf(publish(clients.ana))).toBe('publication-too-large');
    expect(rowOf(clients.ana)).toEqual(before);
  });
});

describe('privacidad de lo publicado', () => {
  const ALLOWED_KEYS = new Set(
    'schema clientName coachName publishedAt routines diet plans memberships charges id name body days weekdays exercises exerciseId sets repsMin repsMax restSeconds loadHint note guidance meals time description priceCents currency planName startOn dayOfMonth closedOn membershipId dueOn amountCents paidOn'.split(
      ' ',
    ),
  );

  const keysIn = (value: unknown): string[] =>
    typeof value !== 'object' || value === null
      ? []
      : Object.entries(value).flatMap(([key, inner]) => [
          ...(Array.isArray(value) ? [] : [key]),
          ...keysIn(inner),
        ]);

  it('no lleva teléfono, notas, etapa, origen, motivos ni nada de otra persona', () => {
    for (const id of [clients.ana, clients.beto]) {
      giveRoutine(context, id, `Rutina del contacto ${id === clients.ana ? 'A' : 'B'}`);
      giveDiet(context, id);
      share(id, true);
      unwrap(publish(id));
    }
    const all = [
      { own: clients.ana, other: clients.beto, foreign: ['Beto', 'contacto B'] },
      { own: clients.beto, other: clients.ana, foreign: ['Ana', 'contacto A'] },
    ];
    for (const { own, other, foreign } of all) {
      const text = rowOf(own).snapshot ?? '';
      const secrets = ['1000002', 'Nota privada', 'instagram', 'cliente"', '2027-01-15'];
      for (const secret of [...secrets, ...foreign, clientUid(db, other)]) {
        expect(text).not.toContain(secret);
      }
      expect(keysIn(JSON.parse(text)).filter((key) => !ALLOWED_KEYS.has(key))).toEqual([]);
      const chargeIds = db
        .prepare(
          'SELECT c.id FROM charges c JOIN memberships m ON m.id = c.membership_id WHERE m.contact_id = ?',
        )
        .pluck();
      expect(snapshotOf(own).charges.map(({ id }) => id)).toEqual(chargeIds.all(own));
    }
  });
});

describe('dirección del servidor', () => {
  it.each([
    [undefined, 'http://127.0.0.1:4310'],
    ['http://192.168.1.20:4310/algo', 'http://192.168.1.20:4310'],
    ['https://ejemplo.test', 'https://ejemplo.test'],
    ['http://ejemplo.test', null],
    ['http://10.evil.test', null],
    ['https://usuario:clave@ejemplo.test', null],
    ['file:///C:/datos', null],
    ['hola', null],
  ])('%s da %s', (address, expected) => {
    expect(readServerUrl({ COACHDESK_SERVIDOR_URL: address })).toBe(expected);
  });
});
