import { useCallback, useEffect, useState } from 'react';
import { type BodyModule, isBodyModuleAvailable, loadBodyModule } from './body-module';

export type BodyModuleState =
  | { status: 'missing' }
  | { status: 'loading' }
  | { status: 'failed'; retry: () => void }
  | { status: 'ready'; module: BodyModule };

export function useBodyModule(): BodyModuleState {
  const [module, setModule] = useState<BodyModule | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isBodyModuleAvailable()) return;
    let isCurrent = attempt >= 0;
    loadBodyModule().then(
      (loaded) => {
        if (isCurrent) setModule(loaded);
      },
      (error: unknown) => {
        console.error('No se pudo cargar la vista 3D', error);
        if (isCurrent) setHasFailed(true);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setHasFailed(false);
    setAttempt((previous) => previous + 1);
  }, []);

  if (!isBodyModuleAvailable()) return { status: 'missing' };
  if (hasFailed) return { status: 'failed', retry };
  return module ? { status: 'ready', module } : { status: 'loading' };
}
