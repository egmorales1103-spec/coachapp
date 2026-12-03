import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildFollowUpGroups,
  FOLLOW_UPS_SCREEN_UNEXPECTED_MESSAGE,
  type FollowUpGroupId,
  followUpsScreenState,
  groupOfFollowUp,
  pendingCountLabel,
  showsOverdueMark,
} from '../src/renderer/src/follow-ups/follow-ups-view';
import type { ContactsLoad, FollowUpsLoad } from '../src/renderer/src/follow-ups/load-states';
import { nextFollowUpLabel } from '../src/renderer/src/follow-ups/next-follow-up-view';
import type { Contact } from '../src/shared/contact';
import type { PendingFollowUp } from '../src/shared/follow-up';
import type { ContactStage, IsoDate } from '../src/shared/rules';

const TODAY = '2026-12-05';
const YESTERDAY = '2026-12-04';
const TOMORROW = '2026-12-06';
const NEXT_WEEK = '2026-12-12';

const contactOf = (id: number, stage: ContactStage = 'negociando'): Contact => ({
  id,
  name: `Persona Ficticia ${id}`,
  stage,
  created_on: '2026-12-01',
  phone: null,
  origin: null,
});

const followUpOf = (contactId: number, dueOn: string | null, overdue = false): PendingFollowUp => ({
  id: contactId * 10,
  contact_id: contactId,
  due_on: dueOn as IsoDate | null,
  note: 'Llamar para coordinar horario',
  done_on: null,
  overdue,
});

const summaryOf = (groups: ReturnType<typeof buildFollowUpGroups>) =>
  groups.map((group) => [group.id, group.rows.map((row) => row.contact.id)]);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('groupOfFollowUp', () => {
  const cases: readonly {
    title: string;
    stage: ContactStage;
    dueOn: string | null;
    overdue: boolean;
    group: FollowUpGroupId;
  }[] = [
    {
      title: 'ayer, atrasado',
      stage: 'negociando',
      dueOn: YESTERDAY,
      overdue: true,
      group: 'overdue',
    },
    { title: 'hoy', stage: 'lead', dueOn: TODAY, overdue: false, group: 'today' },
    { title: 'mañana', stage: 'contactado', dueOn: TOMORROW, overdue: false, group: 'upcoming' },
    { title: 'sin fecha', stage: 'cliente', dueOn: null, overdue: false, group: 'undated' },
    {
      title: 'perdido con fecha pasada',
      stage: 'perdido',
      dueOn: YESTERDAY,
      overdue: false,
      group: 'lost',
    },
    { title: 'perdido de hoy', stage: 'perdido', dueOn: TODAY, overdue: false, group: 'lost' },
    { title: 'perdido sin fecha', stage: 'perdido', dueOn: null, overdue: false, group: 'lost' },
    {
      title: 'perdido con overdue viejo',
      stage: 'perdido',
      dueOn: YESTERDAY,
      overdue: true,
      group: 'lost',
    },
    {
      title: 'ex cliente atrasado',
      stage: 'ex_cliente',
      dueOn: YESTERDAY,
      overdue: true,
      group: 'overdue',
    },
  ];

  it.each(cases)('$title → $group', ({ stage, dueOn, overdue, group }) => {
    const row = { contact: contactOf(1, stage), followUp: followUpOf(1, dueOn, overdue) };
    expect(groupOfFollowUp(row, TODAY)).toBe(group);
  });
});

describe('buildFollowUpGroups', () => {
  it('agrupa ayer, hoy, la semana que viene, sin fecha y perdido en ese orden', () => {
    const contacts = [
      contactOf(1),
      contactOf(2),
      contactOf(3),
      contactOf(4),
      contactOf(5, 'perdido'),
    ];
    const pending = [
      followUpOf(4, null),
      followUpOf(3, NEXT_WEEK),
      followUpOf(5, YESTERDAY),
      followUpOf(2, TODAY),
      followUpOf(1, YESTERDAY, true),
    ];
    expect(summaryOf(buildFollowUpGroups(contacts, pending, TODAY))).toEqual([
      ['overdue', [1]],
      ['today', [2]],
      ['upcoming', [3]],
      ['undated', [4]],
      ['lost', [5]],
    ]);
  });

  it('no muestra los grupos vacíos', () => {
    const groups = buildFollowUpGroups([contactOf(1)], [followUpOf(1, TOMORROW)], TODAY);
    expect(groups.map((group) => group.id)).toEqual(['upcoming']);
    expect(groups[0]?.title).toBe('Próximos');
  });

  it('sin pendientes devuelve una lista vacía', () => {
    expect(buildFollowUpGroups([contactOf(1), contactOf(2)], [], TODAY)).toEqual([]);
  });

  it('ignora un pendiente cuyo contacto no está en la lista', () => {
    const groups = buildFollowUpGroups(
      [contactOf(1)],
      [followUpOf(1, TODAY), followUpOf(99, YESTERDAY, true)],
      TODAY,
    );
    expect(summaryOf(groups)).toEqual([['today', [1]]]);
  });

  it('ordena próximos y atrasados del más cercano o más viejo al más lejano', () => {
    const contacts = [1, 2, 3, 4, 5, 6].map((id) => contactOf(id));
    const pending = [
      followUpOf(1, '2026-12-20'),
      followUpOf(2, '2026-12-01', true),
      followUpOf(3, TOMORROW),
      followUpOf(4, '2026-11-15', true),
      followUpOf(5, NEXT_WEEK),
      followUpOf(6, YESTERDAY, true),
    ];
    expect(summaryOf(buildFollowUpGroups(contacts, pending, TODAY))).toEqual([
      ['overdue', [4, 2, 6]],
      ['upcoming', [3, 5, 1]],
    ]);
  });

  it('hoy y sin fecha conservan el orden de la lista de contactos', () => {
    const contacts = [contactOf(9), contactOf(3), contactOf(5), contactOf(7)];
    const pending = [
      followUpOf(3, TODAY),
      followUpOf(5, null),
      followUpOf(7, TODAY),
      followUpOf(9, null),
    ];
    expect(summaryOf(buildFollowUpGroups(contacts, pending, TODAY))).toEqual([
      ['today', [3, 7]],
      ['undated', [9, 5]],
    ]);
  });

  it('ordena perdidos por fecha y deja los sin fecha al final', () => {
    const contacts = [1, 2, 3, 4].map((id) => contactOf(id, 'perdido'));
    const pending = [
      followUpOf(1, null),
      followUpOf(2, NEXT_WEEK),
      followUpOf(3, '2026-10-01'),
      followUpOf(4, TODAY),
    ];
    expect(summaryOf(buildFollowUpGroups(contacts, pending, TODAY))).toEqual([
      ['lost', [3, 4, 2, 1]],
    ]);
  });

  it('da la misma agrupación y las mismas fechas con zonas horarias opuestas', () => {
    const contacts = [contactOf(1), contactOf(2), contactOf(3), contactOf(4, 'perdido')];
    const pending = [
      followUpOf(1, YESTERDAY, true),
      followUpOf(2, TODAY),
      followUpOf(3, TOMORROW),
      followUpOf(4, YESTERDAY),
    ];
    const render = () =>
      buildFollowUpGroups(contacts, pending, TODAY).map((group) => [
        group.id,
        group.rows.map((row) => nextFollowUpLabel(row.followUp, TODAY)),
      ]);
    vi.stubEnv('TZ', 'Pacific/Kiritimati');
    const east = render();
    vi.stubEnv('TZ', 'Pacific/Pago_Pago');
    const west = render();
    expect(east).toEqual(west);
    expect(east).toEqual([
      ['overdue', ['4 dic 2026']],
      ['today', ['Hoy']],
      ['upcoming', ['6 dic 2026']],
      ['lost', ['4 dic 2026']],
    ]);
  });
});

describe('showsOverdueMark', () => {
  it('marca «atrasado» solo fuera de perdidos y solo si el canal dice overdue', () => {
    expect(showsOverdueMark('overdue', followUpOf(1, YESTERDAY, true))).toBe(true);
    expect(showsOverdueMark('lost', followUpOf(1, YESTERDAY, true))).toBe(false);
    expect(showsOverdueMark('upcoming', followUpOf(1, TOMORROW))).toBe(false);
  });
});

describe('followUpsScreenState', () => {
  const loadedContacts: ContactsLoad = { status: 'loaded', contacts: [contactOf(1)] };
  const loadedFollowUps: FollowUpsLoad = {
    status: 'loaded',
    pending: { today: TODAY as IsoDate, items: [followUpOf(1, TODAY)] },
  };

  it('con los dos canales cargados arma los grupos con el today del canal', () => {
    const state = followUpsScreenState(loadedContacts, loadedFollowUps);
    expect(state).toMatchObject({ status: 'loaded', today: TODAY, count: 1 });
  });

  it('si falla la lista de contactos no muestra ninguna lista a medias', () => {
    const failedContacts: ContactsLoad = { status: 'failed', message: 'Falla de contactos' };
    expect(followUpsScreenState(failedContacts, loadedFollowUps)).toEqual({
      status: 'failed',
      message: 'Falla de contactos',
    });
  });

  it('si fallan los seguimientos no muestra ninguna lista a medias', () => {
    const failedFollowUps: FollowUpsLoad = {
      status: 'failed',
      message: FOLLOW_UPS_SCREEN_UNEXPECTED_MESSAGE,
    };
    expect(followUpsScreenState(loadedContacts, failedFollowUps)).toEqual({
      status: 'failed',
      message: FOLLOW_UPS_SCREEN_UNEXPECTED_MESSAGE,
    });
  });

  it('mientras falta uno de los dos canales sigue cargando', () => {
    expect(followUpsScreenState({ status: 'loading' }, loadedFollowUps)).toEqual({
      status: 'loading',
    });
    expect(followUpsScreenState(loadedContacts, { status: 'loading' })).toEqual({
      status: 'loading',
    });
  });
});

describe('pendingCountLabel', () => {
  it('cuenta los pendientes en singular y plural', () => {
    expect(pendingCountLabel(0)).toBe('Sin pendientes');
    expect(pendingCountLabel(1)).toBe('1 pendiente');
    expect(pendingCountLabel(25)).toBe('25 pendientes');
  });
});
