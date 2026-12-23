import { useEffect, useId, useRef, useState } from 'react';
import styles from './viewer.module.css';

const LINE = 48;

function scrollStep(key: string, { clientHeight, scrollHeight }: HTMLElement): number | null {
  const page = clientHeight * 0.9;
  const steps = new Map([
    ['ArrowDown', LINE],
    ['ArrowUp', -LINE],
    ['PageDown', page],
    ['PageUp', -page],
    ['End', scrollHeight],
    ['Home', -scrollHeight],
  ]);
  return steps.get(key) ?? null;
}

type LicensesState = { name: 'loading' } | { name: 'ready'; text: string } | { name: 'failed' };

export function LicensesDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const textRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const [state, setState] = useState<LicensesState>({ name: 'loading' });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    let isCurrent = true;
    import('virtual:third-party-licenses').then(
      ({ default: text }) => {
        if (isCurrent) setState({ name: 'ready', text });
      },
      (error: unknown) => {
        console.error('No se pudieron cargar las licencias', error);
        if (isCurrent) setState({ name: 'failed' });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className={styles.licenses}
      aria-labelledby={titleId}
      onCancel={(event) => event.stopPropagation()}
      onClose={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <header className={styles.licensesHeader}>
        <h2 id={titleId}>Licencias de terceros</h2>
        <button
          type="button"
          className={styles.chip}
          onClick={() => dialogRef.current?.close()}
          onKeyDown={(event) => {
            const step = textRef.current && scrollStep(event.key, textRef.current);
            if (step === null) return;
            event.preventDefault();
            textRef.current?.scrollBy({ top: step });
          }}
        >
          Cerrar
        </button>
      </header>
      {state.name === 'ready' ? (
        <section ref={textRef} className={styles.licensesText} aria-labelledby={titleId}>
          <pre>{state.text}</pre>
        </section>
      ) : (
        <p role="status">
          {state.name === 'loading' ? 'Cargando…' : 'No se pudieron cargar. Probá de nuevo.'}
        </p>
      )}
    </dialog>
  );
}
