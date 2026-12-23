import type { HTMLAttributes } from 'react';
import { PROGRAM_LIMITS } from '../../../../shared/platform/programs';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { TextAreaField } from '../../components/TextAreaField';
import { TextField } from '../../components/TextField';
import { type FieldErrors, fieldKey } from '../shared/form-view';
import { readClock } from '../shared/time-view';
import { WeekdayPicker } from '../shared/WeekdayPicker';
import { EVERY_DAY_LABEL, weekdaysLabel } from '../shared/weekdays-view';
import type { MealForm } from './diet-view';
import styles from './MealEditor.module.css';

type MealEditorProps = {
  meal: MealForm;
  isFirst: boolean;
  isLast: boolean;
  canDuplicate: boolean;
  errors: FieldErrors;
  handleProps: HTMLAttributes<HTMLSpanElement>;
  onChange: (changes: Partial<Omit<MealForm, 'id'>>) => void;
  onMove: (offset: number) => void;
  onDuplicate: () => void;
  onRemove: () => void;
};

export function MealEditor({
  meal,
  isFirst,
  isLast,
  canDuplicate,
  errors,
  handleProps,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
}: MealEditorProps) {
  const label = meal.name || 'comida sin nombre';

  return (
    <div className={styles.meal}>
      <span {...handleProps} className={styles.handle} title="Arrastrar para ordenar">
        <Icon name="grip-vertical" />
      </span>
      <div className={styles.content}>
        <div className={styles.head}>
          <div className={styles.name}>
            <TextField
              label="Comida"
              placeholder="Ej.: Desayuno"
              data-field={fieldKey(meal.id, 'name')}
              autoComplete="off"
              maxCharacters={PROGRAM_LIMITS.name}
              value={meal.name}
              error={errors[fieldKey(meal.id, 'name')]}
              onChange={(event) => onChange({ name: event.target.value })}
            />
          </div>
          <div className={styles.time}>
            <TextField
              label="Hora (opcional)"
              placeholder="Ej.: 19:30"
              data-field={fieldKey(meal.id, 'time')}
              inputMode="numeric"
              autoComplete="off"
              maxLength={5}
              value={meal.time}
              error={errors[fieldKey(meal.id, 'time')]}
              onBlur={() => {
                const time = readClock(meal.time);
                if (time !== null && time !== meal.time) onChange({ time });
              }}
              onChange={(event) => onChange({ time: event.target.value })}
            />
          </div>
          <div className={styles.actions}>
            <IconButton
              icon="chevron-up"
              label={`Subir ${label}`}
              data-field={fieldKey(meal.id, 'up')}
              disabled={isFirst}
              onClick={() => onMove(-1)}
            />
            <IconButton
              icon="chevron-down"
              label={`Bajar ${label}`}
              data-field={fieldKey(meal.id, 'down')}
              disabled={isLast}
              onClick={() => onMove(1)}
            />
            <IconButton
              icon="copy"
              label={`Duplicar ${label}`}
              disabled={!canDuplicate}
              onClick={onDuplicate}
            />
            <IconButton icon="trash-2" label={`Quitar ${label}`} onClick={onRemove} />
          </div>
        </div>
        <TextAreaField
          label="Indicaciones"
          placeholder="Escribilas como se las dirías a tu cliente"
          data-field={fieldKey(meal.id, 'description')}
          rows={2}
          maxCharacters={PROGRAM_LIMITS.mealDescription}
          value={meal.description}
          error={errors[fieldKey(meal.id, 'description')]}
          onChange={(event) => onChange({ description: event.target.value })}
        />
        <div className={styles.weekdays}>
          <WeekdayPicker
            label={`Días de ${label}`}
            isLabelHidden
            value={meal.weekdays}
            onChange={(weekdays) => onChange({ weekdays })}
          />
          <span className={styles.weekdaysLabel}>
            {weekdaysLabel(meal.weekdays, EVERY_DAY_LABEL)}
          </span>
        </div>
      </div>
    </div>
  );
}
