import { useEffect, useState } from 'react';
import type { Program } from '../../../../shared/platform/coach-ipc';
import type { ProgramKind } from '../../../../shared/platform/programs';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Icon } from '../../components/Icon';
import { Notice } from '../../components/Notice';
import { platformApi } from '../shared/platform-api';
import { type Load, loadFrom, request } from '../shared/request';
import styles from './Pickers.module.css';
import {
  KIND_TEXTS,
  PROGRAM_ACTION_UNEXPECTED_MESSAGE,
  PROGRAMS_UNEXPECTED_MESSAGE,
  programSummary,
  templatesOf,
} from './programs-view';

type TemplatePickerDialogProps = {
  kind: ProgramKind;
  contactId: number;
  replaces: string | null;
  onClose: () => void;
  onAssigned: () => void;
};

export function TemplatePickerDialog({
  kind,
  contactId,
  replaces,
  onClose,
  onAssigned,
}: TemplatePickerDialogProps) {
  const [load, setLoad] = useState<Load<Program[]>>({ status: 'loading' });
  const [assigningId, setAssigningId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;
    void request(() => platformApi.listPrograms({ kind }), PROGRAMS_UNEXPECTED_MESSAGE).then(
      (outcome) => {
        if (isCurrent) setLoad(loadFrom(outcome));
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [kind]);

  async function assign(template: Program) {
    if (assigningId !== null) return;
    setAssigningId(template.id);
    setError(null);
    const outcome = await request(
      () => platformApi.assignProgram({ id: template.id, contactId }),
      PROGRAM_ACTION_UNEXPECTED_MESSAGE,
    );
    setAssigningId(null);
    if (outcome.ok) onAssigned();
    else setError(outcome.message);
  }

  const templates = load.status === 'loaded' ? templatesOf(load.value, kind) : [];

  return (
    <Dialog
      title={kind === 'routine' ? 'Elegir una rutina' : 'Elegir una dieta'}
      onClose={onClose}
      actions={<Button onClick={onClose}>Cancelar</Button>}
    >
      <p>
        Se crea una copia que podés ajustar sin tocar la plantilla.
        {replaces && ` Reemplaza a «${replaces}».`}
      </p>
      {error && <Notice tone="error" title={error} />}
      {load.status === 'loading' && <p role="status">Cargando…</p>}
      {load.status === 'failed' && (
        <Notice tone="error" title={KIND_TEXTS[kind].loadError} detail={load.message} />
      )}
      {load.status === 'loaded' && templates.length === 0 && (
        <p>
          {KIND_TEXTS[kind].emptyTitle}. Creala desde la sección «{KIND_TEXTS[kind].title}».
        </p>
      )}
      <ul className={styles.options}>
        {templates.map((template) => (
          <li key={template.id}>
            <button
              type="button"
              className={styles.option}
              aria-busy={assigningId === template.id || undefined}
              onClick={() => void assign(template)}
            >
              <span className={styles.optionName}>
                {template.name}
                <span className={styles.optionDetail}>{programSummary(template)}</span>
              </span>
              <Icon name="chevron-right" />
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
