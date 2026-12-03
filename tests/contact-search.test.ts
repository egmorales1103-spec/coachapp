import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import {
  CONTACT_SEARCH_MAX_LENGTH,
  filterContacts,
  filteredCountLabel,
  isSearchActive,
  matchesContactSearch,
  normalizeSearchText,
} from '../src/renderer/src/contacts/contact-search';
import type { Contact } from '../src/shared/contact';

const contactNamed = (id: number, name: string, phone: string | null): Contact => ({
  id,
  name,
  phone,
  stage: 'lead',
  origin: null,
  created_on: '2026-12-01',
});

const anaPerez = contactNamed(1, 'Ana Pérez', '+50688341201');
const jose = contactNamed(2, 'José Mora', null);
const joseWithoutAccent = contactNamed(3, 'Jose Rojas', null);
const mariaAbroad = contactNamed(4, 'María Jiménez', '+13055550142');
const munoz = contactNamed(5, 'Laura Muñoz', '+50670125590');
const symbols = contactNamed(6, 'Pablo (Box) 100% *pro* \\ fit', null);

describe('matchesContactSearch', () => {
  it.each([
    ['ana', anaPerez],
    ['PEREZ', anaPerez],
    ['pérez', anaPerez],
    ['  ana  ', anaPerez],
    ['jose', jose],
    ['josé', joseWithoutAccent],
    ['JOSÉ', jose],
    ['munoz', munoz],
    ['muñoz', munoz],
    ['8834 1201', anaPerez],
    ['88341201', anaPerez],
    ['8834-1201', anaPerez],
    ['+506 8834 1201', anaPerez],
    ['+50688341201', anaPerez],
    ['50688341201', anaPerez],
    ['(506) 8834.1201', anaPerez],
    ['1201', anaPerez],
    ['+1 305', mariaAbroad],
    ['(', symbols],
    ['*', symbols],
    ['\\', symbols],
    ['%', symbols],
  ])('«%s» encuentra a %o', (query, contact) => {
    expect(matchesContactSearch(contact, query)).toBe(true);
  });

  it.each([
    ['pedro', anaPerez],
    ['8834 9999', anaPerez],
    ['Ana 8834', anaPerez],
    ['1201', jose],
    ['8834+1201', anaPerez],
    ['.*', anaPerez],
    ['(', anaPerez],
  ])('«%s» no encuentra a %o', (query, contact) => {
    expect(matchesContactSearch(contact, query)).toBe(false);
  });

  it('busca por nombre un contacto sin teléfono aunque lo buscado sean dígitos', () => {
    const withDigitsInName = contactNamed(7, 'Gimnasio 24', null);
    expect(matchesContactSearch(withDigitsInName, '24')).toBe(true);
  });
});

describe('normalizeSearchText', () => {
  it('quita tildes, diéresis y mayúsculas', () => {
    expect(normalizeSearchText('  ÁNGELA Güell Muñoz ')).toBe('angela guell munoz');
  });

  it('trata la forma compuesta y la descompuesta de una tilde igual', () => {
    expect(normalizeSearchText('José')).toBe(normalizeSearchText('José'));
  });
});

describe('filterContacts', () => {
  const everyone = [anaPerez, jose, joseWithoutAccent, mariaAbroad, munoz, symbols];

  it.each(['', '   ', '\t'])('con «%s» devuelve la lista completa', (query) => {
    expect(filterContacts(everyone, query)).toBe(everyone);
    expect(isSearchActive(query)).toBe(false);
  });

  it('devuelve los que coinciden por nombre o por teléfono, en el mismo orden', () => {
    expect(filterContacts(everyone, 'jose')).toEqual([jose, joseWithoutAccent]);
    expect(filterContacts(everyone, '5')).toEqual([anaPerez, mariaAbroad, munoz]);
  });

  it('devuelve una lista vacía si nada coincide', () => {
    expect(filterContacts(everyone, 'zzz')).toEqual([]);
  });

  it('filtra 5000 contactos ficticios en menos de 50 ms (mediana de varias corridas)', () => {
    const fictitious = Array.from({ length: 5000 }, (_, index) =>
      contactNamed(
        index,
        `Persona Ficticia Ñandú Pérez ${index}`,
        index % 3 === 0 ? null : `+5068${String(index).padStart(7, '0')}`,
      ),
    );
    const queries = ['pérez 49', 'nandu', '8000 1234', 'sin coincidencia alguna'];
    filterContacts(fictitious, queries[0] ?? '');
    const durations = Array.from({ length: 21 }, (_, run) => {
      const query = queries[run % queries.length] ?? '';
      const start = performance.now();
      filterContacts(fictitious, query);
      return performance.now() - start;
    }).sort((first, second) => first - second);
    const median = durations[Math.floor(durations.length / 2)] ?? Number.POSITIVE_INFINITY;
    expect(median).toBeLessThan(50);
  });
});

describe('filteredCountLabel', () => {
  it('dice cuántos se muestran de cuántos hay', () => {
    expect(filteredCountLabel(3, 7)).toBe('3 de 7 contactos');
    expect(filteredCountLabel(0, 1)).toBe('0 de 1 contacto');
    expect(filteredCountLabel(12, 1250)).toMatch(/^12 de 1\s250 contactos$/);
  });
});

describe('largo máximo de la búsqueda', () => {
  it('es de 100 caracteres', () => {
    expect(CONTACT_SEARCH_MAX_LENGTH).toBe(100);
  });
});
