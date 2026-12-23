import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { ClientSnapshot } from '../../shared/platform/snapshot';
import type { IsoDate } from '../../shared/rules/date';
import type { ClientState, ClientStore } from '../data/client-store';
import { localDateOf } from '../format';
import type { AppUpdate } from './app-update';
import type { InstallPrompt } from './install-prompt';

export interface ClientServices {
  store: ClientStore;
  update: AppUpdate;
  install: InstallPrompt;
}

export const ClientContext = createContext<ClientServices | null>(null);

export function useServices(): ClientServices {
  const services = useContext(ClientContext);
  if (!services) throw new Error('Falta el contexto de la app');
  return services;
}

export function useClientState(): ClientState {
  const { store } = useServices();
  return useSyncExternalStore(store.subscribe, store.getState);
}

export const useSnapshot = (): ClientSnapshot | null =>
  useClientState().space?.published?.snapshot ?? null;

const DAY_CHECK_MS = 30_000;

export function useToday(): IsoDate {
  const [today, setToday] = useState(() => localDateOf(new Date()));
  useEffect(() => {
    const refresh = () => setToday(localDateOf(new Date()));
    const timer = setInterval(refresh, DAY_CHECK_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return today;
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    },
    () => window.matchMedia(query).matches,
  );
}

export const WIDE_QUERY = '(min-width: 56.25em)';
