import { useEffect } from 'react';
import { loadBodyModule } from './body-module';

const SAVE_BODY_MESSAGE = 'save-body';
const QUIET_MS = 8_000;
const LATEST_IDLE_MS = 10_000;
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'visibilitychange'] as const;

export interface ConnectionHints {
  saveData?: boolean;
  effectiveType?: string;
}

export const allowsBackgroundDownload = (connection: ConnectionHints | undefined): boolean =>
  connection?.saveData !== true && (connection?.effectiveType ?? '4g') === '4g';

const canDownloadNow = (): boolean =>
  navigator.onLine &&
  document.visibilityState === 'visible' &&
  allowsBackgroundDownload((navigator as { connection?: ConnectionHints }).connection);

async function saveBody(): Promise<void> {
  try {
    const { offlineFileUrls } = await loadBodyModule();
    const urls = offlineFileUrls?.() ?? [];
    if (urls.length === 0) return;
    navigator.serviceWorker.controller?.postMessage({ type: SAVE_BODY_MESSAGE, urls });
  } catch (error) {
    console.warn('El cuerpo 3D no quedó guardado; se guardará al abrirlo', error);
  }
}

function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === 'undefined') {
    run();
    return () => undefined;
  }
  const request = requestIdleCallback(run, { timeout: LATEST_IDLE_MS });
  return () => cancelIdleCallback(request);
}

export function useOfflineBody(isBusy: boolean): void {
  useEffect(() => {
    if (isBusy || !('serviceWorker' in navigator)) return;
    let cancelIdle = (): void => undefined;
    let timer = 0;
    const stop = () => {
      clearTimeout(timer);
      cancelIdle();
      for (const name of ACTIVITY) document.removeEventListener(name, wait, true);
    };
    const save = () => {
      if (!navigator.serviceWorker.controller || !canDownloadNow()) {
        wait();
        return;
      }
      stop();
      void saveBody();
    };
    const wait = () => {
      clearTimeout(timer);
      cancelIdle();
      timer = window.setTimeout(() => {
        cancelIdle = whenIdle(save);
      }, QUIET_MS);
    };
    for (const name of ACTIVITY) {
      document.addEventListener(name, wait, { capture: true, passive: true });
    }
    wait();
    return stop;
  }, [isBusy]);
}
