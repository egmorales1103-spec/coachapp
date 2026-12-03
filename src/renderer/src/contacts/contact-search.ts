import type { Contact } from '../../../shared/contact';

export const CONTACT_SEARCH_MAX_LENGTH = 100;
export const CONTACT_SEARCH_LABEL = 'Buscar por nombre o teléfono';
export const NO_SEARCH_RESULTS_TITLE = 'Ningún contacto coincide con la búsqueda';
export const NO_SEARCH_RESULTS_DESCRIPTION = 'Probá con otra parte del nombre o del teléfono.';
export const CLEAR_SEARCH_LABEL = 'Limpiar búsqueda';

type SearchableContact = Pick<Contact, 'name' | 'phone'>;

const DIACRITICAL_MARKS = /\p{M}/gu;
const PHONE_LIKE_QUERY = /^\+?[\d\s().-]*$/;
const NON_DIGITS = /\D/g;
const ANY_DIGIT = /\d/;

const countFormat = new Intl.NumberFormat('es-CR');

export function normalizeSearchText(text: string): string {
  return text.toLocaleLowerCase('es-CR').normalize('NFD').replace(DIACRITICAL_MARKS, '').trim();
}

export function isSearchActive(query: string): boolean {
  return query.trim() !== '';
}

function phoneDigitsOfQuery(trimmedQuery: string): string | null {
  if (!PHONE_LIKE_QUERY.test(trimmedQuery) || !ANY_DIGIT.test(trimmedQuery)) return null;
  return trimmedQuery.replace(NON_DIGITS, '');
}

function contactMatcher(query: string): (contact: SearchableContact) => boolean {
  const trimmedQuery = query.trim();
  const normalizedQuery = normalizeSearchText(trimmedQuery);
  const queryDigits = phoneDigitsOfQuery(trimmedQuery);
  return (contact) => {
    if (normalizeSearchText(contact.name).includes(normalizedQuery)) return true;
    if (queryDigits === null || contact.phone === null) return false;
    return contact.phone.replace(NON_DIGITS, '').includes(queryDigits);
  };
}

export function matchesContactSearch(contact: SearchableContact, query: string): boolean {
  return contactMatcher(query)(contact);
}

export function filterContacts<T extends SearchableContact>(
  contacts: readonly T[],
  query: string,
): readonly T[] {
  if (!isSearchActive(query)) return contacts;
  return contacts.filter(contactMatcher(query));
}

export function filteredCountLabel(shown: number, total: number): string {
  const noun = total === 1 ? 'contacto' : 'contactos';
  return `${countFormat.format(shown)} de ${countFormat.format(total)} ${noun}`;
}
