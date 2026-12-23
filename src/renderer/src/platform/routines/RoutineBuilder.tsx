import { useCallback, useMemo, useRef, useState } from 'react';
import type { Program } from '../../../../shared/platform/coach-ipc';
import type { Exercise } from '../../../../shared/platform/exercises';
import { PROGRAM_LIMITS } from '../../../../shared/platform/programs';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { TextField } from '../../components/TextField';
import { fieldKey, HEALTH_REMINDER, NAME_ERROR_KEY } from '../shared/form-view';
import { ProgramEditorFrame } from '../shared/ProgramEditorFrame';
import { UndoBar } from '../shared/UndoBar';
import { useFieldFocus } from '../shared/use-field-focus';
import { type ProgramOwner, useProgramEditor } from '../shared/use-program-editor';
import { NO_FIXED_DAY_LABEL, weekdaysLabel } from '../shared/weekdays-view';
import { DayEditor } from './DayEditor';
import { ExerciseLibrary } from './ExerciseLibrary';
import styles from './RoutineBuilder.module.css';
import {
  addDay,
  addExercise,
  canAddDay,
  canAddExercise,
  checkRoutine,
  dayHasError,
  dayOfError,
  duplicateDay,
  emptyRoutineForm,
  exerciseCountLabel,
  moveDay,
  type Removal,
  type RoutineForm,
  removalLabel,
  removeDay,
  removeExercise,
  restoreRemoval,
  routineFormFrom,
} from './routine-view';

type RoutineBuilderProps = {
  program: Extract<Program, { kind: 'routine' }> | null;
  owner: ProgramOwner | null;
  backLabel: string;
  onBack: () => void;
};

export function RoutineBuilder({ program, owner, backLabel, onBack }: RoutineBuilderProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<RoutineForm | null>(null);
  const focusField = useFieldFocus(bodyRef);
  const [activeDayId, setActiveDayId] = useState<string | null>(null);
  const [removals, setRemovals] = useState<Removal[]>([]);
  const [announcement, setAnnouncement] = useState('');

  const showInvalidField = useCallback(
    (field: string) => {
      const dayId = formRef.current ? dayOfError(formRef.current, field) : null;
      if (dayId) setActiveDayId(dayId);
      focusField(field);
    },
    [focusField],
  );

  const editor = useProgramEditor<RoutineForm>({
    program,
    owner,
    initialForm: () => (program ? routineFormFrom(program.name, program.body) : emptyRoutineForm()),
    check: checkRoutine,
    onInvalid: showInvalidField,
  });
  const { form, setForm, errors } = editor;
  formRef.current = form;

  const day = form.days.find(({ id }) => id === activeDayId) ?? form.days[0] ?? null;
  const lastRemoval = removals.at(-1) ?? null;

  const timesInDay = useMemo(() => {
    const times = new Map<string, number>();
    for (const { exerciseId } of day?.exercises ?? []) {
      times.set(exerciseId, (times.get(exerciseId) ?? 0) + 1);
    }
    return times;
  }, [day]);

  function handleAddDay() {
    const next = addDay(form);
    const added = next.days.at(-1);
    setForm(next);
    if (!added) return;
    setActiveDayId(added.id);
    focusField(fieldKey(added.id, 'name'));
  }

  function handleAddExercise(exercise: Exercise) {
    if (!day) return;
    setForm(addExercise(form, day.id, exercise.id));
    setAnnouncement(`${exercise.name}: agregado a ${day.name || 'este día'}.`);
  }

  function handleDuplicateDay(dayId: string) {
    const next = duplicateDay(form, dayId);
    const copy = next.days[next.days.findIndex(({ id }) => id === dayId) + 1];
    setForm(next);
    if (!copy) return;
    setActiveDayId(copy.id);
    focusField(fieldKey(copy.id, 'name'));
  }

  function applyRemoval(result: { form: RoutineForm; removal: Removal } | null) {
    if (!result) return;
    setForm(result.form);
    setRemovals([...removals, result.removal]);
  }

  function handleRemoveDay(dayId: string) {
    const index = form.days.findIndex(({ id }) => id === dayId);
    const neighbor = form.days[index + 1] ?? form.days[index - 1] ?? null;
    applyRemoval(removeDay(form, dayId));
    setActiveDayId(neighbor?.id ?? null);
    focusField(neighbor ? fieldKey(neighbor.id, 'tab') : 'add-day');
  }

  function handleRemoveExercise(entryId: string) {
    if (!day) return;
    const index = day.exercises.findIndex(({ id }) => id === entryId);
    const neighbor = day.exercises[index + 1] ?? day.exercises[index - 1];
    applyRemoval(removeExercise(form, day.id, entryId));
    focusField(neighbor ? fieldKey(neighbor.id, 'sets') : fieldKey(day.id, 'name'));
  }

  function undoRemoval() {
    if (!lastRemoval) return;
    setForm(restoreRemoval(form, lastRemoval));
    setRemovals(removals.slice(0, -1));
    if (lastRemoval.kind === 'day') {
      setActiveDayId(lastRemoval.day.id);
      focusField(fieldKey(lastRemoval.day.id, 'tab'));
    } else {
      setActiveDayId(lastRemoval.dayId);
      focusField(fieldKey(lastRemoval.exercise.id, 'sets'));
    }
  }

  const baseTitle = program ? 'Editar rutina' : 'Nueva rutina';

  return (
    <ProgramEditorFrame
      title={owner ? `${baseTitle} de ${owner.name}` : baseTitle}
      backLabel={backLabel}
      errors={errors}
      failure={editor.failure}
      isDirty={editor.isDirty}
      saveState={editor.saveState}
      onSave={editor.save}
      onBack={onBack}
      bodyRef={bodyRef}
    >
      <p role="status" className={styles.announcement}>
        {announcement}
      </p>
      <div className={styles.workspace}>
        <div className={styles.editor}>
          <TextField
            label="Nombre de la rutina"
            placeholder="Ej.: Fuerza, cuerpo completo"
            hint={HEALTH_REMINDER}
            data-field={NAME_ERROR_KEY}
            maxCharacters={PROGRAM_LIMITS.name}
            autoComplete="off"
            value={form.name}
            error={errors[NAME_ERROR_KEY]}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <nav aria-label="Días de la rutina" className={styles.days}>
            {form.days.map((item) => (
              <button
                key={item.id}
                type="button"
                className={styles.dayTab}
                data-field={fieldKey(item.id, 'tab')}
                aria-current={item.id === day?.id ? 'true' : undefined}
                onClick={() => setActiveDayId(item.id)}
              >
                <span className={styles.dayTabName}>
                  {dayHasError(item, errors) && (
                    <Icon name="circle-alert" size={14} label="Con errores" />
                  )}
                  {item.name || 'Sin nombre'}
                </span>
                <span className={styles.dayTabDetail}>
                  {weekdaysLabel(item.weekdays, NO_FIXED_DAY_LABEL)}
                </span>
                <span className={styles.dayTabDetail}>
                  {exerciseCountLabel(item.exercises.length)}
                </span>
              </button>
            ))}
            {canAddDay(form) && (
              <button
                type="button"
                className={styles.addDay}
                data-field="add-day"
                onClick={handleAddDay}
              >
                <Icon name="plus" />
                Agregar día
              </button>
            )}
          </nav>
          {day ? (
            <DayEditor
              key={day.id}
              form={form}
              day={day}
              errors={errors}
              canDuplicate={canAddDay(form)}
              onChange={setForm}
              onMoveDay={(offset) => setForm(moveDay(form, day.id, offset))}
              onDuplicateDay={() => handleDuplicateDay(day.id)}
              onRemoveDay={() => handleRemoveDay(day.id)}
              onRemoveExercise={handleRemoveExercise}
              onFocusField={focusField}
            />
          ) : (
            <div className={styles.noDays}>
              <p>Esta rutina no tiene días.</p>
              <Button icon="plus" onClick={handleAddDay}>
                Agregar día
              </Button>
            </div>
          )}
        </div>
        <ExerciseLibrary
          dayName={day ? day.name || 'Sin nombre' : null}
          isFull={day !== null && !canAddExercise(day)}
          timesInDay={timesInDay}
          onAdd={handleAddExercise}
        />
      </div>
      <UndoBar
        message={lastRemoval && removalLabel(lastRemoval)}
        onUndo={undoRemoval}
        onDismiss={() => setRemovals([])}
      />
    </ProgramEditorFrame>
  );
}
