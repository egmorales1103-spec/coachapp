import { type HTMLAttributes, type KeyboardEvent, useId, useState } from 'react';
import { findExercise } from '../../../../shared/platform/exercises';
import { PROGRAM_LIMITS } from '../../../../shared/platform/programs';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { tidyTypedText } from '../../components/tidy-typed-text';
import { ExerciseDialog } from '../body/ExerciseDialog';
import { type FieldErrors, fieldKey } from '../shared/form-view';
import styles from './ExerciseRow.module.css';
import { type ExerciseForm, exerciseName } from './routine-view';

type NumberField = 'sets' | 'repsMin' | 'repsMax' | 'rest';
type EditableField = NumberField | 'loadHint' | 'note';
type CheckedField = EditableField | 'exercise';

const CHECKED_FIELDS: readonly CheckedField[] = [
  'exercise',
  'sets',
  'repsMin',
  'repsMax',
  'rest',
  'loadHint',
  'note',
];
const FIELD_LABELS: Record<Exclude<EditableField, 'note'>, string> = {
  sets: 'Series',
  repsMin: 'Repeticiones, mínimo',
  repsMax: 'Repeticiones, máximo',
  rest: 'Descanso en segundos',
  loadHint: 'Carga',
};

type ExerciseRowProps = {
  exercise: ExerciseForm;
  position: number;
  isFirst: boolean;
  isLast: boolean;
  errors: FieldErrors;
  handleProps: HTMLAttributes<HTMLSpanElement>;
  onChange: (changes: Partial<Omit<ExerciseForm, 'id' | 'exerciseId'>>) => void;
  onMove: (offset: number) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onNext: (field: EditableField) => void;
};

export function ExerciseRow({
  exercise,
  position,
  isFirst,
  isLast,
  errors,
  handleProps,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
  onNext,
}: ExerciseRowProps) {
  const id = useId();
  const [isNoteOpen, setIsNoteOpen] = useState(exercise.note !== '');
  const [isShown, setIsShown] = useState(false);
  const shown = isShown ? findExercise(exercise.exerciseId) : undefined;
  const name = exerciseName(exercise.exerciseId);
  const errorOf = (field: CheckedField) => errors[fieldKey(exercise.id, field)];
  const shownErrors = CHECKED_FIELDS.flatMap((field) => {
    const message = errorOf(field);
    return message ? [{ field, message }] : [];
  });

  function goToNextRow(event: KeyboardEvent, field: EditableField) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    onNext(field);
  }

  const errorProps = (field: CheckedField) => ({
    'aria-invalid': errorOf(field) ? true : undefined,
    'aria-describedby': errorOf(field) ? `${id}-${field}-error` : undefined,
  });

  const numberInput = (field: NumberField, placeholder?: string) => (
    <input
      id={`${id}-${field}`}
      data-field={fieldKey(exercise.id, field)}
      className={styles.input}
      inputMode="numeric"
      autoComplete="off"
      maxLength={4}
      placeholder={placeholder}
      value={exercise[field]}
      aria-label={`${FIELD_LABELS[field]} de ${name}`}
      {...errorProps(field)}
      onChange={(event) => onChange({ [field]: event.target.value })}
      onFocus={(event) => event.target.select()}
      onKeyDown={(event) => goToNextRow(event, field)}
    />
  );

  return (
    <div className={styles.row}>
      <span {...handleProps} className={styles.handle} title="Arrastrar para ordenar">
        <Icon name="grip-vertical" />
      </span>
      <div className={styles.identity}>
        <span className={styles.name}>
          <span className={styles.position}>{position}</span>
          <button
            type="button"
            className={styles.open}
            title="Ver cómo se hace"
            onClick={() => setIsShown(true)}
          >
            {name}
          </button>
        </span>
        {!isNoteOpen && (
          <button type="button" className={styles.noteToggle} onClick={() => setIsNoteOpen(true)}>
            Agregar indicaciones
          </button>
        )}
      </div>
      <div className={styles.fields}>
        <div className={styles.cell}>
          <span className={styles.label}>Series</span>
          {numberInput('sets')}
        </div>
        <div className={styles.cell}>
          <span className={styles.label}>Repeticiones</span>
          <span className={styles.range}>
            {numberInput('repsMin', 'mín.')}
            <span aria-hidden="true">a</span>
            {numberInput('repsMax', 'máx.')}
          </span>
        </div>
        <div className={styles.cell}>
          <span className={styles.label}>Descanso (s)</span>
          {numberInput('rest')}
        </div>
        <div className={styles.cell}>
          <span className={styles.label}>Carga</span>
          <input
            data-field={fieldKey(exercise.id, 'loadHint')}
            className={styles.input}
            autoComplete="off"
            placeholder="Opcional"
            value={exercise.loadHint}
            aria-label={`${FIELD_LABELS.loadHint} de ${name}`}
            {...errorProps('loadHint')}
            onChange={(event) => {
              tidyTypedText(event, PROGRAM_LIMITS.loadHint);
              onChange({ loadHint: event.target.value });
            }}
            onKeyDown={(event) => goToNextRow(event, 'loadHint')}
          />
        </div>
      </div>
      <div className={styles.actions}>
        <IconButton
          icon="chevron-up"
          label={`Subir ${name}`}
          data-field={fieldKey(exercise.id, 'up')}
          disabled={isFirst}
          onClick={() => onMove(-1)}
        />
        <IconButton
          icon="chevron-down"
          label={`Bajar ${name}`}
          data-field={fieldKey(exercise.id, 'down')}
          disabled={isLast}
          onClick={() => onMove(1)}
        />
        <IconButton icon="copy" label={`Duplicar ${name}`} onClick={onDuplicate} />
        <IconButton
          icon="trash-2"
          label={`Quitar ${name}`}
          data-field={fieldKey(exercise.id, 'exercise')}
          onClick={onRemove}
        />
      </div>
      {isNoteOpen && (
        <textarea
          className={`${styles.input} ${styles.note}`}
          aria-label={`Indicaciones de ${name}`}
          placeholder="Indicaciones para tu cliente"
          rows={1}
          data-field={fieldKey(exercise.id, 'note')}
          {...errorProps('note')}
          value={exercise.note}
          onChange={(event) => {
            tidyTypedText(event, PROGRAM_LIMITS.note);
            onChange({ note: event.target.value });
          }}
          onBlur={() => setIsNoteOpen(exercise.note.trim() !== '')}
        />
      )}
      {shown && <ExerciseDialog exercise={shown} onClose={() => setIsShown(false)} />}
      {shownErrors.length > 0 && (
        <div className={styles.errors}>
          {shownErrors.map(({ field, message }) => (
            <p key={field} id={`${id}-${field}-error`}>
              <Icon name="circle-alert" size={14} />
              {message}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
