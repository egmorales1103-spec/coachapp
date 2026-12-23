import { useSyncExternalStore } from 'react';

export const SECTIONS = ['hoy', 'rutinas', 'dieta', 'cuerpo', 'cuenta'] as const;
export type Section = (typeof SECTIONS)[number];

export interface Route {
  section: Section | 'entrenar';
  detail: string | null;
}

export function parseRoute(hash: string): Route {
  const [name = '', detail = ''] = hash.replace(/^#\/?/, '').split('/');
  if (name === 'entrenar') return { section: 'entrenar', detail: null };
  const section = SECTIONS.find((known) => known === name) ?? 'hoy';
  return { section, detail: detail || null };
}

export const routeHref = (section: Route['section'], detail?: string): string =>
  detail ? `#/${section}/${detail}` : `#/${section}`;

const subscribe = (listener: () => void): (() => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};

const readHash = (): string => window.location.hash;

export const useRoute = (): Route => parseRoute(useSyncExternalStore(subscribe, readHash));

export function goTo(section: Route['section'], detail?: string): void {
  window.location.hash = routeHref(section, detail);
}

export function replaceRoute(section: Route['section'], detail?: string): void {
  window.history.replaceState(null, '', `/${routeHref(section, detail)}`);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}
