import { type ReactNode, type Ref, useEffect, useRef } from 'react';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { Notice } from '../../components/Notice';
import { type FieldErrors, FORM_ERROR_KEY } from './form-view';
import { useRequestLeave } from './LeaveGuard';
import styles from './ProgramEditorFrame.module.css';
import type { SaveState } from './use-program-editor';

type ProgramEditorFrameProps = {
  title: string;
  backLabel: string;
  errors: FieldErrors;
  failure: string | null;
  isDirty: boolean;
  saveState: SaveState;
  onSave: () => Promise<boolean>;
  onBack: () => void;
  bodyRef: Ref<HTMLDivElement>;
  children: ReactNode;
};

function saveMessage(saveState: SaveState, isDirty: boolean, errorCount: number): string {
  if (errorCount > 0) return 'Revisá los campos marcados';
  if (isDirty) return 'Cambios sin guardar';
  return saveState === 'saved' ? 'Guardado' : '';
}

export function ProgramEditorFrame({
  title,
  backLabel,
  errors,
  failure,
  isDirty,
  saveState,
  onSave,
  onBack,
  bodyRef,
  children,
}: ProgramEditorFrameProps) {
  const requestLeave = useRequestLeave();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const formError = errors[FORM_ERROR_KEY] ?? failure;

  useEffect(() => titleRef.current?.focus(), []);

  return (
    <section className={styles.editor} aria-labelledby="program-editor-title">
      <header className={styles.header}>
        <IconButton icon="arrow-left" label={backLabel} onClick={() => requestLeave(onBack)} />
        <h1 id="program-editor-title" ref={titleRef} tabIndex={-1}>
          {title}
        </h1>
        <p role="status" className={styles.status}>
          {saveMessage(saveState, isDirty, Object.keys(errors).length)}
        </p>
        <Button
          variant="primary"
          title="Ctrl+S"
          aria-keyshortcuts="Control+S"
          isLoading={saveState === 'saving'}
          loadingLabel="Guardando…"
          onClick={() => void onSave()}
        >
          Guardar
        </Button>
      </header>
      {formError && <Notice tone="error" title={formError} />}
      <div ref={bodyRef}>{children}</div>
    </section>
  );
}
