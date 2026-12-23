import { useCallback, useEffect, useRef, useState } from 'react';
import type { Program } from '../../../../shared/platform/coach-ipc';
import type { ProgramDraft } from '../../../../shared/platform/programs';
import { PROGRAM_SAVE_UNEXPECTED_MESSAGE } from '../templates/programs-view';
import type { FieldErrors } from './form-view';
import { useUnsavedWork } from './LeaveGuard';
import { platformApi } from './platform-api';
import { request } from './request';

export type ProgramOwner = { id: number; name: string };

export type SaveState = 'idle' | 'saving' | 'saved' | 'invalid' | 'failed';

type Check = { ok: true; draft: ProgramDraft } | { ok: false; errors: FieldErrors };

type ProgramEditorOptions<Form> = {
  program: Program | null;
  owner: ProgramOwner | null;
  initialForm: () => Form;
  check: (form: Form) => Check;
  onInvalid: (firstField: string) => void;
};

const NO_ERRORS: FieldErrors = {};

export function useProgramEditor<Form>({
  program,
  owner,
  initialForm,
  check,
  onInvalid,
}: ProgramEditorOptions<Form>) {
  const [form, setForm] = useState(initialForm);
  const [savedText, setSavedText] = useState(() => JSON.stringify(form));
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [failure, setFailure] = useState<string | null>(null);
  const [showsErrors, setShowsErrors] = useState(false);
  const programId = useRef(program?.id ?? null);
  const isSavingRef = useRef(false);
  const isDirty = JSON.stringify(form) !== savedText;

  const ownerId = owner?.id ?? null;

  const save = useCallback(async (): Promise<boolean> => {
    if (isSavingRef.current) return false;
    const checked = check(form);
    if (!checked.ok) {
      setShowsErrors(true);
      setSaveState('invalid');
      const [firstField] = Object.keys(checked.errors);
      if (firstField) onInvalid(firstField);
      return false;
    }
    isSavingRef.current = true;
    setSaveState('saving');
    setFailure(null);
    const id = programId.current;
    const outcome = await request(
      () =>
        id === null
          ? platformApi.createProgram({ ...checked.draft, contactId: ownerId })
          : platformApi.updateProgram({ ...checked.draft, id }),
      PROGRAM_SAVE_UNEXPECTED_MESSAGE,
    );
    isSavingRef.current = false;
    if (!outcome.ok) {
      setFailure(outcome.message);
      setSaveState('failed');
      return false;
    }
    programId.current = outcome.value.id;
    setSavedText(JSON.stringify(form));
    setShowsErrors(false);
    setSaveState('saved');
    return true;
  }, [form, check, onInvalid, ownerId]);

  useUnsavedWork(isDirty, save);

  useEffect(() => {
    function saveWithKeyboard(event: KeyboardEvent) {
      const isShortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's';
      if (!isShortcut) return;
      event.preventDefault();
      if (!event.repeat && !document.querySelector('dialog[open]')) void save();
    }
    window.addEventListener('keydown', saveWithKeyboard);
    return () => window.removeEventListener('keydown', saveWithKeyboard);
  }, [save]);

  const checked = showsErrors ? check(form) : null;
  const errors = checked && !checked.ok ? checked.errors : NO_ERRORS;

  return { form, setForm, errors, failure, isDirty, saveState, save };
}
