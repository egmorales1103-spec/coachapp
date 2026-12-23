import { type FormEvent, useId, useState } from 'react';
import type { Program } from '../../../../shared/platform/coach-ipc';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { TextField } from '../../components/TextField';
import { platformApi } from '../shared/platform-api';
import { request } from '../shared/request';
import { PROGRAM_SAVE_UNEXPECTED_MESSAGE } from '../templates/programs-view';

type SaveTemplateDialogProps = {
  program: Program;
  maxCharacters: number;
  onClose: () => void;
  onSaved: (name: string) => void;
};

export function SaveTemplateDialog({
  program,
  maxCharacters,
  onClose,
  onSaved,
}: SaveTemplateDialogProps) {
  const formId = useId();
  const [name, setName] = useState(program.name);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isSaving) return;
    if (name.trim() === '') {
      setError('Escribí un nombre para la plantilla.');
      return;
    }
    setIsSaving(true);
    const outcome = await request(
      () => platformApi.saveProgramAsTemplate({ id: program.id, name }),
      PROGRAM_SAVE_UNEXPECTED_MESSAGE,
    );
    setIsSaving(false);
    if (outcome.ok) onSaved(outcome.value.name);
    else setError(outcome.message);
  }

  return (
    <Dialog
      title="Guardar como plantilla"
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            isLoading={isSaving}
            loadingLabel="Guardando…"
          >
            Guardar plantilla
          </Button>
        </>
      }
    >
      <p>
        La plantilla no queda ligada a este cliente. Revisá que las notas no digan nada personal.
      </p>
      <form id={formId} noValidate onSubmit={(event) => void submit(event)}>
        <TextField
          label="Nombre de la plantilla"
          autoComplete="off"
          maxCharacters={maxCharacters}
          value={name}
          error={error}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
        />
      </form>
    </Dialog>
  );
}
