import { type FormEvent, useId, useState } from 'react';
import { PROGRAM_LIMITS } from '../../../../shared/platform/programs';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { TextField } from '../../components/TextField';
import { usePlatform } from './PlatformProvider';

type CoachNameDialogProps = {
  title: string;
  description: string;
  submitLabel: string;
  onClose: () => void;
  onSaved: () => void;
};

export function CoachNameDialog({
  title,
  description,
  submitLabel,
  onClose,
  onSaved,
}: CoachNameDialogProps) {
  const { status, renameCoach } = usePlatform();
  const formId = useId();
  const [name, setName] = useState(status?.coachName ?? '');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isSaving) return;
    if (name.trim() === '') {
      setError('Escribí tu nombre.');
      return;
    }
    setIsSaving(true);
    const outcome = await renameCoach(name);
    setIsSaving(false);
    if (outcome.ok) onSaved();
    else setError(outcome.message);
  }

  return (
    <Dialog
      title={title}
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
            {submitLabel}
          </Button>
        </>
      }
    >
      <p>{description}</p>
      <form id={formId} noValidate onSubmit={(event) => void submit(event)}>
        <TextField
          label="Tu nombre"
          autoComplete="off"
          maxCharacters={PROGRAM_LIMITS.name}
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
