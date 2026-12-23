import { useCallback, useEffect, useState } from 'react';

type BodyModule = typeof import('../../../../body');

export type BodyModuleState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; module: BodyModule };

export function useBodyModule(): { state: BodyModuleState; retry: () => void } {
  const [state, setState] = useState<BodyModuleState>({ status: 'loading' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      setState({ status: 'ready', module: await import('../../../../body') });
    } catch (error) {
      console.error('No se pudo cargar la vista 3D', error);
      setState({ status: 'failed' });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { state, retry: () => void load() };
}
