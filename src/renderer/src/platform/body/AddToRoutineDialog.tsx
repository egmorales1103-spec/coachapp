import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import type { Program } from '../../../../shared/platform/coach-ipc';
import type { Exercise } from '../../../../shared/platform/exercises';
import { PROGRAM_LIMITS, type ProgramDraft } from '../../../../shared/platform/programs';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Notice } from '../../components/Notice';
import { SelectField } from '../../components/SelectField';
import { TextField } from '../../components/TextField';
import {
  EMPTY_PRESCRIPTION,
  emptyDay,
  type Prescription,
  routineNameProblem,
} from '../routines/routine-view';
import { platformApi } from '../shared/platform-api';
import { type Load, loadFrom, request } from '../shared/request';
import {
  KIND_TEXTS,
  PROGRAM_SAVE_UNEXPECTED_MESSAGE,
  PROGRAMS_UNEXPECTED_MESSAGE,
  templatesOf,
} from '../templates/programs-view';
import styles from './AddToRoutineDialog.module.css';
import {
  type PrescriptionErrors,
  prescriptionFor,
  type RoutineProgram,
  routineWithExercise,
} from './body-view';

const NEW_ROUTINE = 'new';

type SavedRoutine = Extract<Program, { kind: 'routine' }>;

type AddToRoutineDialogProps = {
  exercise: Exercise;
  onClose: () => void;
  onAdded: (message: string) => void;
};

const FIELDS: readonly { name: keyof Prescription; label: string }[] = [
  { name: 'sets', label: 'Series' },
  { name: 'repsMin', label: 'Repeticiones, mín.' },
  { name: 'repsMax', label: 'Repeticiones, máx.' },
  { name: 'rest', label: 'Descanso (s)' },
];

export function AddToRoutineDialog({ exercise, onClose, onAdded }: AddToRoutineDialogProps) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [newDay] = useState(() => emptyDay(1));
  const [load, setLoad] = useState<Load<SavedRoutine[]>>({ status: 'loading' });
  const [routineId, setRoutineId] = useState(NEW_ROUTINE);
  const [dayId, setDayId] = useState('');
  const [newName, setNewName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [prescription, setPrescription] = useState<Prescription>(EMPTY_PRESCRIPTION);
  const [errors, setErrors] = useState<PrescriptionErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const routines = load.status === 'loaded' ? load.value : [];
  const routine = routines.find(({ id }) => String(id) === routineId) ?? null;
  const isNew = routine === null;

  useEffect(() => {
    let isCurrent = true;
    void request(
      () => platformApi.listPrograms({ kind: 'routine' }),
      PROGRAMS_UNEXPECTED_MESSAGE,
    ).then((outcome) => {
      if (!isCurrent) return;
      if (!outcome.ok) {
        setLoad(loadFrom(outcome));
        return;
      }
      const templates = templatesOf(outcome.value, 'routine').filter(
        (program): program is SavedRoutine => program.kind === 'routine',
      );
      setLoad({ status: 'loaded', value: templates });
      const [first] = templates;
      const day = first?.body.days[0];
      if (!first || !day) return;
      setRoutineId(String(first.id));
      setDayId(day.id);
      setPrescription(prescriptionFor(first, day.id));
    });
    return () => {
      isCurrent = false;
    };
  }, []);

  function chooseRoutine(value: string) {
    const chosen = routines.find(({ id }) => String(id) === value);
    const day = chosen?.body.days[0];
    setRoutineId(value);
    setDayId(day?.id ?? '');
    setPrescription(chosen && day ? prescriptionFor(chosen, day.id) : EMPTY_PRESCRIPTION);
    setErrors({});
  }

  function chooseDay(value: string) {
    setDayId(value);
    if (routine) setPrescription(prescriptionFor(routine, value));
    setErrors({});
  }

  function focusInvalidField() {
    requestAnimationFrame(() =>
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    );
  }

  const saveDraft = (draft: ProgramDraft) =>
    request(
      () =>
        routine
          ? platformApi.updateProgram({ ...draft, id: routine.id })
          : platformApi.createProgram({ ...draft, contactId: null }),
      PROGRAM_SAVE_UNEXPECTED_MESSAGE,
    );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isSaving) return;
    const nameProblem = isNew ? routineNameProblem(newName) : null;
    setNameError(nameProblem);
    const target: RoutineProgram = routine ?? {
      name: nameProblem ? exercise.name : newName,
      body: { days: [{ ...newDay, exercises: [] }] },
    };
    const day = target.body.days.find(({ id }) => id === (isNew ? newDay.id : dayId));
    const result = routineWithExercise(target, day?.id ?? '', exercise.id, prescription);
    setErrors(result.ok ? {} : result.errors);
    setFailure(result.ok ? null : result.message);
    if (!result.ok || nameProblem) {
      focusInvalidField();
      return;
    }
    setIsSaving(true);
    const outcome = await saveDraft(result.draft);
    setIsSaving(false);
    if (outcome.ok) {
      onAdded(`Agregaste ${exercise.name} a «${outcome.value.name}», ${day?.name ?? ''}.`);
    } else setFailure(outcome.message);
  }

  return (
    <Dialog
      title={`Agregar ${exercise.name}`}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={load.status !== 'loaded'}
            isLoading={isSaving}
            loadingLabel="Agregando…"
          >
            Agregar
          </Button>
        </>
      }
    >
      {failure && <Notice tone="error" title={failure} />}
      {load.status === 'loading' && <p role="status">Cargando…</p>}
      {load.status === 'failed' && (
        <Notice tone="error" title={KIND_TEXTS.routine.loadError} detail={load.message} />
      )}
      {load.status === 'loaded' && (
        <form
          ref={formRef}
          id={formId}
          noValidate
          className={styles.form}
          onSubmit={(event) => void submit(event)}
        >
          <SelectField
            label="Rutina"
            value={routineId}
            options={[
              ...routines.map(({ id, name }) => ({ value: String(id), label: name })),
              { value: NEW_ROUTINE, label: 'Crear una rutina nueva' },
            ]}
            onChange={(event) => chooseRoutine(event.target.value)}
          />
          {isNew ? (
            <TextField
              label="Nombre de la rutina"
              autoComplete="off"
              maxCharacters={PROGRAM_LIMITS.name}
              value={newName}
              error={nameError}
              onChange={(event) => setNewName(event.target.value)}
            />
          ) : (
            <SelectField
              label="Día"
              value={dayId}
              options={
                routine.body.days.length === 0
                  ? [{ value: '', label: 'Esta rutina no tiene días' }]
                  : routine.body.days.map(({ id, name }) => ({ value: id, label: name }))
              }
              onChange={(event) => chooseDay(event.target.value)}
            />
          )}
          <div className={styles.numbers}>
            {FIELDS.map(({ name, label }) => (
              <TextField
                key={name}
                label={label}
                inputMode="numeric"
                autoComplete="off"
                maxCharacters={4}
                value={prescription[name]}
                error={errors[name]}
                onChange={(event) =>
                  setPrescription({ ...prescription, [name]: event.target.value })
                }
              />
            ))}
          </div>
        </form>
      )}
    </Dialog>
  );
}
