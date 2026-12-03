import type { Contact } from '../../../shared/contact';
import type { PendingFollowUp } from '../../../shared/follow-up';
import type { ContactsLoad, FollowUpsLoad } from './load-states';
import { pendingByContact } from './next-follow-up-view';

export const FOLLOW_UPS_TITLE = 'Seguimientos';
export const FOLLOW_UPS_SCREEN_UNEXPECTED_MESSAGE =
  'Los seguimientos siguen guardados en tu computadora. Probá de nuevo.';
export const EMPTY_FOLLOW_UPS_TITLE = 'No tenés seguimientos pendientes';
export const EMPTY_FOLLOW_UPS_DESCRIPTION =
  'Fijá el próximo seguimiento desde el detalle de un contacto.';
export const BACK_TO_FOLLOW_UPS_LABEL = 'Volver a seguimientos';

export type FollowUpGroupId = 'overdue' | 'today' | 'upcoming' | 'undated' | 'lost';

export const FOLLOW_UP_GROUP_ORDER: readonly FollowUpGroupId[] = [
  'overdue',
  'today',
  'upcoming',
  'undated',
  'lost',
];

const GROUP_TITLES: Record<FollowUpGroupId, string> = {
  overdue: 'Atrasados',
  today: 'Hoy',
  upcoming: 'Próximos',
  undated: 'Sin fecha',
  lost: 'Perdidos',
};

export type FollowUpRow = { contact: Contact; followUp: PendingFollowUp };

export type FollowUpGroup = { id: FollowUpGroupId; title: string; rows: FollowUpRow[] };

export function followUpGroupTitle(group: FollowUpGroupId): string {
  return GROUP_TITLES[group];
}

export function groupOfFollowUp(row: FollowUpRow, today: string): FollowUpGroupId {
  if (row.contact.stage === 'perdido') return 'lost';
  if (row.followUp.overdue) return 'overdue';
  if (row.followUp.due_on === null) return 'undated';
  if (row.followUp.due_on === today) return 'today';
  return 'upcoming';
}

export function showsOverdueMark(group: FollowUpGroupId, followUp: PendingFollowUp): boolean {
  return group !== 'lost' && followUp.overdue;
}

function compareByDueOnUndatedLast(first: FollowUpRow, second: FollowUpRow): number {
  const firstDue = first.followUp.due_on;
  const secondDue = second.followUp.due_on;
  if (firstDue === secondDue) return 0;
  if (firstDue === null) return 1;
  if (secondDue === null) return -1;
  return firstDue < secondDue ? -1 : 1;
}

export function buildFollowUpGroups(
  contacts: readonly Contact[],
  pendingFollowUps: readonly PendingFollowUp[],
  today: string,
): FollowUpGroup[] {
  const followUpByContact = pendingByContact(pendingFollowUps);
  const rowsByGroup = new Map<FollowUpGroupId, FollowUpRow[]>(
    FOLLOW_UP_GROUP_ORDER.map((group) => [group, []]),
  );
  for (const contact of contacts) {
    const followUp = followUpByContact.get(contact.id);
    if (followUp === undefined) continue;
    const row = { contact, followUp };
    rowsByGroup.get(groupOfFollowUp(row, today))?.push(row);
  }
  return FOLLOW_UP_GROUP_ORDER.map((group) => ({
    id: group,
    title: followUpGroupTitle(group),
    rows: (rowsByGroup.get(group) ?? []).sort(compareByDueOnUndatedLast),
  })).filter((group) => group.rows.length > 0);
}

const countFormat = new Intl.NumberFormat('es-CR');

export function pendingCountLabel(count: number): string {
  if (count === 0) return 'Sin pendientes';
  if (count === 1) return '1 pendiente';
  return `${countFormat.format(count)} pendientes`;
}

export type FollowUpsScreenState =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; today: string; groups: FollowUpGroup[]; count: number };

export function followUpsScreenState(
  contactsLoad: ContactsLoad,
  followUpsLoad: FollowUpsLoad,
): FollowUpsScreenState {
  if (contactsLoad.status === 'failed') return contactsLoad;
  if (followUpsLoad.status === 'failed') return followUpsLoad;
  if (contactsLoad.status === 'loading' || followUpsLoad.status === 'loading') {
    return { status: 'loading' };
  }
  const { today, items } = followUpsLoad.pending;
  const groups = buildFollowUpGroups(contactsLoad.contacts, items, today);
  const count = groups.reduce((total, group) => total + group.rows.length, 0);
  return { status: 'loaded', today, groups, count };
}
