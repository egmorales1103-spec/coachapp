import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';

export function useFieldFocus(container: RefObject<HTMLElement | null>) {
  const target = useRef<string | null>(null);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    if (request === 0 || target.current === null) return;
    const selector = `[data-field="${CSS.escape(target.current)}"]`;
    target.current = null;
    container.current?.querySelector<HTMLElement>(selector)?.focus();
  }, [request, container]);

  return useCallback((field: string) => {
    target.current = field;
    setRequest((count) => count + 1);
  }, []);
}
