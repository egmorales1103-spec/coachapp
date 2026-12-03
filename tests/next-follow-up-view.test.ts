import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoadRequests } from '../src/renderer/src/follow-ups/load-requests';
import {
  loadFailureMessage,
  NO_FOLLOW_UP_LABEL,
  nextFollowUpLabel,
  pendingByContact,
  TODAY_LABEL,
} from '../src/renderer/src/follow-ups/next-follow-up-view';
import type { PendingFollowUp } from '../src/shared/follow-up';
import type { IsoDate } from '../src/shared/rules';

const TODAY = '2026-12-05';

const followUpOf = (contactId: number, dueOn: string | null, overdue = false): PendingFollowUp => ({
  id: contactId * 10,
  contact_id: contactId,
  due_on: dueOn as IsoDate | null,
  note: 'Llamar',
  done_on: null,
  overdue,
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('nextFollowUpLabel', () => {
  it('dice «—» sin seguimiento pendiente', () => {
    expect(nextFollowUpLabel(null, TODAY)).toBe(NO_FOLLOW_UP_LABEL);
  });

  it('dice «Sin fecha» si el pendiente no tiene fecha', () => {
    expect(nextFollowUpLabel(followUpOf(1, null), TODAY)).toBe('Sin fecha');
  });

  it('dice «Hoy» si la fecha es el today del canal', () => {
    expect(nextFollowUpLabel(followUpOf(1, TODAY), TODAY)).toBe(TODAY_LABEL);
  });

  it('muestra la fecha con el formato de la guía en otro caso, también si está atrasado', () => {
    expect(nextFollowUpLabel(followUpOf(1, '2026-12-06'), TODAY)).toBe('6 dic 2026');
    expect(nextFollowUpLabel(followUpOf(1, '2026-12-01', true), TODAY)).toBe('1 dic 2026');
  });

  it('da la misma fecha con zonas horarias opuestas', () => {
    vi.stubEnv('TZ', 'Pacific/Kiritimati');
    expect(nextFollowUpLabel(followUpOf(1, '2026-12-06'), TODAY)).toBe('6 dic 2026');
    vi.stubEnv('TZ', 'Pacific/Pago_Pago');
    expect(nextFollowUpLabel(followUpOf(1, '2026-12-06'), TODAY)).toBe('6 dic 2026');
  });
});

describe('pendingByContact', () => {
  it('indexa cada pendiente por su contacto', () => {
    const map = pendingByContact([followUpOf(1, TODAY), followUpOf(4, null)]);
    expect(map.get(4)?.due_on).toBeNull();
    expect(map.get(2)).toBeUndefined();
  });
});

describe('loadFailureMessage', () => {
  it('usa el mensaje del canal y, si no hay, el de respaldo', () => {
    expect(loadFailureMessage([{ code: 'x', message: 'Del canal' }], 'Respaldo')).toBe('Del canal');
    expect(loadFailureMessage([], 'Respaldo')).toBe('Respaldo');
  });
});

describe('LoadRequests', () => {
  it('una carga completa vieja no pisa a una más nueva', () => {
    const requests = new LoadRequests();
    const older = requests.startAll();
    const newer = requests.startAll();
    expect(requests.isLatestAll(older)).toBe(false);
    expect(requests.isLatestAll(newer)).toBe(true);
  });

  it('una carga completa invalida un reintento de seguimientos en curso', () => {
    const requests = new LoadRequests();
    const retry = requests.startFollowUps();
    const all = requests.startAll();
    expect(requests.isLatestFollowUps(retry)).toBe(false);
    expect(requests.isLatestFollowUps(all)).toBe(true);
  });

  it('un reintento posterior gana sobre los seguimientos de una carga completa anterior', () => {
    const requests = new LoadRequests();
    const all = requests.startAll();
    const retry = requests.startFollowUps();
    expect(requests.isLatestAll(all)).toBe(true);
    expect(requests.isLatestFollowUps(all)).toBe(false);
    expect(requests.isLatestFollowUps(retry)).toBe(true);
  });

  it('un reintento viejo de seguimientos no pisa a uno nuevo', () => {
    const requests = new LoadRequests();
    const older = requests.startFollowUps();
    const newer = requests.startFollowUps();
    expect(requests.isLatestFollowUps(older)).toBe(false);
    expect(requests.isLatestFollowUps(newer)).toBe(true);
  });
});
