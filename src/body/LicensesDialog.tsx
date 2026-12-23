import { useEffect, useId, useRef, useState } from 'react';
import styles from './viewer.module.css';

type LicensesState = { name: 'loading' } | { name: 'ready'; text: string } | { name: 'failed' };

export function LicensesDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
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
      dialog?.close();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className={styles.licenses}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <header className={styles.licensesHeader}>
        <h2 id={titleId}>Licencias de terceros</h2>
        <button type="button" className={styles.chip} onClick={onClose}>
          Cerrar
        </button>
      </header>
      {state.name === 'ready' ? (
        <section className={styles.licensesText} aria-labelledby={titleId}>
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
