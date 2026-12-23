import { PROGRAM_LIMITS } from '../../../../shared/platform/programs';
import { IconButton } from '../../components/IconButton';
import { TextField } from '../../components/TextField';
import { countLabel, type FieldErrors, fieldKey } from '../shared/form-view';
import { useRowDrag } from '../shared/use-row-drag';
import { WeekdayPicker } from '../shared/WeekdayPicker';
import styles from './DayEditor.module.css';
import { ExerciseRow } from './ExerciseRow';
import {
  type DayForm,
  duplicateExercise,
  exerciseCountLabel,
  moveExercise,
  type RoutineForm,
  setsOfDay,
  updateDay,
  updateExercise,
  workedGroups,
} from './routine-view';

type DayEditorProps = {
  form: RoutineForm;
  day: DayForm;
  errors: FieldErrors;
  canDuplicate: boolean;
  onChange: (form: RoutineForm) => void;
  onMoveDay: (offset: number) => void;
  onDuplicateDay: () => void;
  onRemoveDay: () => void;
  onRemoveExercise: (entryId: string) => void;
  onFocusField: (field: string) => void;
};

function daySummary(day: DayForm): string {
  const parts = [exerciseCountLabel(day.exercises.length)];
  const sets = setsOfDay(day);
  if (sets > 0) parts.push(countLabel(sets, 'serie', 'series'));
  parts.push(...workedGroups(day.exercises.map(({ exerciseId }) => exerciseId)));
  return parts.join(' · ');
}

export function DayEditor({
  form,
  day,
  errors,
  canDuplicate,
  onChange,
  onMoveDay,
  onDuplicateDay,
  onRemoveDay,
  onRemoveExercise,
  onFocusField,
}: DayEditorProps) {
  const dayIndex = form.days.indexOf(day);
  const label = day.name || 'día sin nombre';
  const { handleProps, rowProps, rowState } = useRowDrag((from, to) =>
    onChange(moveExercise(form, day.id, from, to)),
  );

  function moveByButton(index: number, entryId: string, offset: number) {
    onChange(moveExercise(form, day.id, index, index + offset));
    const target = index + offset;
    const reachesEnd = target === 0 || target === day.exercises.length - 1;
    const direction = offset < 0 ? 'up' : 'down';
    const opposite = offset < 0 ? 'down' : 'up';
    onFocusField(fieldKey(entryId, reachesEnd ? opposite : direction));
  }

  return (
    <section className={styles.day} aria-label={`Contenido de ${label}`}>
      <div className={styles.header}>
        <div className={styles.dayName}>
          <TextField
            label="Nombre del día"
            data-field={fieldKey(day.id, 'name')}
            maxCharacters={PROGRAM_LIMITS.name}
            autoComplete="off"
            value={day.name}
            error={errors[fieldKey(day.id, 'name')]}
            onChange={(event) => onChange(updateDay(form, day.id, { name: event.target.value }))}
          />
        </div>
        <WeekdayPicker
          label="Días de la semana"
          value={day.weekdays}
          onChange={(weekdays) => onChange(updateDay(form, day.id, { weekdays }))}
        />
        <div className={styles.dayActions}>
          <IconButton
            icon="arrow-left"
            label={`Mover ${label} antes`}
            disabled={dayIndex === 0}
            onClick={() => onMoveDay(-1)}
          />
          <span className={styles.mirrored}>
            <IconButton
              icon="arrow-left"
              label={`Mover ${label} después`}
              disabled={dayIndex === form.days.length - 1}
              onClick={() => onMoveDay(1)}
            />
          </span>
          <IconButton
            icon="copy"
            label={`Duplicar ${label}`}
            disabled={!canDuplicate}
            onClick={onDuplicateDay}
          />
          <IconButton icon="trash-2" label={`Quitar ${label}`} onClick={onRemoveDay} />
        </div>
      </div>
      {day.exercises.length === 0 ? (
        <p className={styles.empty}>
          Elegí ejercicios de la lista. El primero lo completás vos; los siguientes copian sus
          series, repeticiones y descanso para que solo cambiés lo distinto.
        </p>
      ) : (
        <>
          <div className={styles.columns} aria-hidden="true">
            <span className={styles.exerciseColumn}>Ejercicio</span>
            <span>Series</span>
            <span>Repeticiones</span>
            <span>Descanso</span>
            <span>Carga</span>
          </div>
          <ol className={styles.list}>
            {day.exercises.map((exercise, index) => (
              <li
                key={exercise.id}
                className={styles.item}
                {...rowProps(index)}
                {...rowState(index, day.exercises.length)}
              >
                <ExerciseRow
                  exercise={exercise}
                  position={index + 1}
                  isFirst={index === 0}
                  isLast={index === day.exercises.length - 1}
                  errors={errors}
                  handleProps={handleProps(index)}
                  onChange={(changes) =>
                    onChange(updateExercise(form, day.id, exercise.id, changes))
                  }
                  onMove={(offset) => moveByButton(index, exercise.id, offset)}
                  onDuplicate={() => onChange(duplicateExercise(form, day.id, exercise.id))}
                  onRemove={() => onRemoveExercise(exercise.id)}
                  onNext={(field) => {
                    const next = day.exercises[index + 1];
                    if (next) onFocusField(fieldKey(next.id, field));
                  }}
                />
              </li>
            ))}
          </ol>
        </>
      )}
      <p className={styles.summary}>{daySummary(day)}</p>
    </section>
  );
}
