import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import type { Mounted } from './engine';

type Engine = typeof import('./engine');

export type StageStatus =
  | { name: 'loading'; share: number }
  | { name: 'ready' }
  | { name: 'recovering' }
  | { name: 'failed' };

export interface StageRequest {
  host: HTMLElement;
  isCalm: boolean;
  signal: AbortSignal;
  onProgress: (share: number) => void;
  stageEvents: { onContextLost: () => void; onContextRestored: () => void };
}

const RECOVERY_LIMIT_MS = 6000;
const CALM_QUERY = '(prefers-reduced-motion: reduce)';

export const prefersCalm = (): boolean => window.matchMedia(CALM_QUERY).matches;

export function useStage<View>(
  hostRef: RefObject<HTMLElement | null>,
  mount: (engine: Engine, request: StageRequest) => Promise<Mounted<View> | null>,
): { status: StageStatus; viewRef: RefObject<View | null>; retry: () => void } {
  const viewRef = useRef<View | null>(null);
  const mountRef = useRef(mount);
  const [status, setStatus] = useState<StageStatus>({ name: 'loading', share: 0 });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || attempt < 0) return;
    const controller = new AbortController();
    const { signal } = controller;
    let mounted: Mounted<View> | null = null;
    let recovery: number | undefined;
    let isLost = false;

    const show = (next: StageStatus) => {
      if (!signal.aborted) setStatus(next);
    };
    const close = () => {
      viewRef.current = null;
      mounted?.close();
      mounted = null;
    };
    const fail = (error: unknown) => {
      if (signal.aborted) return;
      console.error('La vista 3D no pudo abrir', error);
      close();
      show({ name: 'failed' });
    };
    const start = async () => {
      const engine = await import('./engine');
      if (signal.aborted) return;
      const result = await mountRef.current(engine, {
        host,
        isCalm: prefersCalm(),
        signal,
        onProgress: (share) => show({ name: 'loading', share }),
        stageEvents: {
          onContextLost: () => {
            isLost = true;
            window.clearTimeout(recovery);
            show({ name: 'recovering' });
            recovery = window.setTimeout(
              () => fail(new Error('El contexto WebGL no volvió')),
              RECOVERY_LIMIT_MS,
            );
          },
          onContextRestored: () => {
            isLost = false;
            window.clearTimeout(recovery);
            if (mounted) show({ name: 'ready' });
          },
        },
      });
      if (!result) return;
      if (signal.aborted) {
        result.close();
        return;
      }
      mounted = result;
      viewRef.current = result.view;
      if (!isLost) show({ name: 'ready' });
    };

    start().catch(fail);
    return () => {
      controller.abort();
      window.clearTimeout(recovery);
      close();
    };
  }, [hostRef, attempt]);

  const retry = useCallback(() => {
    setStatus({ name: 'loading', share: 0 });
    setAttempt((previous) => previous + 1);
  }, []);

  return { status, viewRef, retry };
}
