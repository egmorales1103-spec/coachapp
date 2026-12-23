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
  const inFlight = useRef<Promise<boolean> | null>(null);
  const formRef = useRef(form);
  const savedTextRef = useRef(savedText);
  const isDirty = JSON.stringify(form) !== savedText;

  useEffect(() => {
    formRef.current = form;
  }, [form]);

  const hasUnsavedChanges = useCallback(
    () => JSON.stringify(formRef.current) !== savedTextRef.current,
    [],
  );

  const settle = useCallback(async () => {
    while (inFlight.current) await inFlight.current;
  }, []);

  const ownerId = owner?.id ?? null;

  const saveCurrentForm = useCallback(async (): Promise<boolean> => {
    const current = formRef.current;
    const checked = check(current);
    if (!checked.ok) {
      setShowsErrors(true);
      setSaveState('invalid');
      const [firstField] = Object.keys(checked.errors);
      if (firstField) onInvalid(firstField);
      return false;
    }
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
    if (!outcome.ok) {
      setFailure(outcome.message);
      setSaveState('failed');
      return false;
    }
    programId.current = outcome.value.id;
    savedTextRef.current = JSON.stringify(current);
    setSavedText(savedTextRef.current);
    setShowsErrors(false);
    setSaveState('saved');
    return true;
  }, [check, onInvalid, ownerId]);

  const save = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) {
      await settle();
      if (!hasUnsavedChanges()) return true;
    }
    const attempt = saveCurrentForm();
    inFlight.current = attempt;
    try {
      return await attempt;
    } finally {
      inFlight.current = null;
    }
  }, [saveCurrentForm, settle, hasUnsavedChanges]);

  useUnsavedWork({ hasUnsavedChanges, settle, save });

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
