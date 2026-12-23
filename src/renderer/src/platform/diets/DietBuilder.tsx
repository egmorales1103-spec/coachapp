import { useRef, useState } from 'react';
import type { Program } from '../../../../shared/platform/coach-ipc';
import { PROGRAM_LIMITS, weekdayOf } from '../../../../shared/platform/programs';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { TextAreaField } from '../../components/TextAreaField';
import { TextField } from '../../components/TextField';
import { fieldKey, GUIDANCE_ERROR_KEY, HEALTH_REMINDER, NAME_ERROR_KEY } from '../shared/form-view';
import { ProgramEditorFrame } from '../shared/ProgramEditorFrame';
import { localDate, readClock } from '../shared/time-view';
import { UndoBar } from '../shared/UndoBar';
import { useFieldFocus } from '../shared/use-field-focus';
import { type ProgramOwner, useProgramEditor } from '../shared/use-program-editor';
import { useRowDrag } from '../shared/use-row-drag';
import { WeekdayPicker } from '../shared/WeekdayPicker';
import styles from './DietBuilder.module.css';
import {
  addMeal,
  canAddMeal,
  checkDiet,
  type DietForm,
  dietFormFrom,
  duplicateMeal,
  emptyDietForm,
  type MealForm,
  type MealRemoval,
  mealsOnWeekday,
  moveMeal,
  removeMeal,
  restoreMeal,
  updateMeal,
} from './diet-view';
import { MealEditor } from './MealEditor';

type DietBuilderProps = {
  program: Extract<Program, { kind: 'diet' }> | null;
  owner: ProgramOwner | null;
  backLabel: string;
  onBack: () => void;
};

export function DietBuilder({ program, owner, backLabel, onBack }: DietBuilderProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const focusField = useFieldFocus(bodyRef);
  const [removals, setRemovals] = useState<MealRemoval[]>([]);
  const editor = useProgramEditor<DietForm>({
    program,
    owner,
    initialForm: () => (program ? dietFormFrom(program.name, program.body) : emptyDietForm()),
    check: checkDiet,
    onInvalid: focusField,
  });
  const { form, setForm, errors } = editor;
  const { handleProps, rowProps, rowState } = useRowDrag((from, to) =>
    setForm(moveMeal(form, from, to)),
  );
  const lastRemoval = removals.at(-1) ?? null;

  function handleAdd() {
    const next = addMeal(form);
    const added = next.meals.at(-1);
    setForm(next);
    if (added) focusField(fieldKey(added.id, 'name'));
  }

  function handleMove(index: number, mealId: string, offset: number) {
    const target = index + offset;
    setForm(moveMeal(form, index, target));
    const reachesEnd = target === 0 || target === form.meals.length - 1;
    const direction = offset < 0 ? 'up' : 'down';
    const opposite = offset < 0 ? 'down' : 'up';
    focusField(fieldKey(mealId, reachesEnd ? opposite : direction));
  }

  function handleRemove(index: number, mealId: string) {
    const result = removeMeal(form, mealId);
    if (!result) return;
    const neighbor = form.meals[index + 1] ?? form.meals[index - 1];
    setForm(result.form);
    setRemovals([...removals, result.removal]);
    focusField(neighbor ? fieldKey(neighbor.id, 'name') : 'add-meal');
  }

  function undoRemoval() {
    if (!lastRemoval) return;
    setForm(restoreMeal(form, lastRemoval));
    setRemovals(removals.slice(0, -1));
    focusField(fieldKey(lastRemoval.meal.id, 'name'));
  }

  const baseTitle = program ? 'Editar dieta' : 'Nueva dieta';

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
      <div className={styles.workspace}>
        <div className={styles.editor}>
          <TextField
            label="Nombre de la dieta"
            placeholder="Ej.: Semana laboral"
            data-field={NAME_ERROR_KEY}
            maxCharacters={PROGRAM_LIMITS.name}
            autoComplete="off"
            value={form.name}
            error={errors[NAME_ERROR_KEY]}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <TextAreaField
            label="Indicaciones generales (opcional)"
            hint={HEALTH_REMINDER}
            data-field={GUIDANCE_ERROR_KEY}
            error={errors[GUIDANCE_ERROR_KEY]}
            rows={2}
            maxCharacters={PROGRAM_LIMITS.guidance}
            value={form.guidance}
            onChange={(event) => setForm({ ...form, guidance: event.target.value })}
          />
          <h2 className={styles.mealsTitle}>Comidas</h2>
          <ol className={styles.meals}>
            {form.meals.map((meal, index) => (
              <li
                key={meal.id}
                className={styles.item}
                {...rowProps(index)}
                {...rowState(index, form.meals.length)}
              >
                <MealEditor
                  meal={meal}
                  isFirst={index === 0}
                  isLast={index === form.meals.length - 1}
                  canDuplicate={canAddMeal(form)}
                  errors={errors}
                  handleProps={handleProps(index)}
                  onChange={(changes) => setForm(updateMeal(form, meal.id, changes))}
                  onMove={(offset) => handleMove(index, meal.id, offset)}
                  onDuplicate={() => setForm(duplicateMeal(form, meal.id))}
                  onRemove={() => handleRemove(index, meal.id)}
                />
              </li>
            ))}
          </ol>
          <div>
            <Button
              icon="plus"
              data-field="add-meal"
              disabled={!canAddMeal(form)}
              onClick={handleAdd}
            >
              Agregar comida
            </Button>
          </div>
        </div>
        <DayPreview meals={form.meals} />
      </div>
      <UndoBar
        message={lastRemoval && `Quitaste «${lastRemoval.meal.name || 'comida sin nombre'}».`}
        onUndo={undoRemoval}
        onDismiss={() => setRemovals([])}
      />
    </ProgramEditorFrame>
  );
}

function DayPreview({ meals }: { meals: readonly MealForm[] }) {
  const [weekday, setWeekday] = useState(() => weekdayOf(localDate(new Date())));
  const visibleMeals = mealsOnWeekday(meals, weekday);

  return (
    <aside className={styles.preview} aria-labelledby="diet-preview-title">
      <h2 id="diet-preview-title" className={styles.previewTitle}>
        Así queda cada día
      </h2>
      <WeekdayPicker
        label="Día para revisar"
        isLabelHidden
        isSingle
        value={[weekday]}
        onChange={([chosen]) => setWeekday(chosen ?? weekday)}
      />
      {visibleMeals.length === 0 ? (
        <p className={styles.previewEmpty}>Este día no tiene comidas.</p>
      ) : (
        <ol className={styles.previewList}>
          {visibleMeals.map((meal) => (
            <li key={meal.id}>
              <span className={styles.previewTime}>
                {readClock(meal.time) ?? <Icon name="clock-3" size={14} label="Sin hora" />}
              </span>
              <span className={styles.previewText}>
                <strong>{meal.name || 'Sin nombre'}</strong>
                <span>{meal.description}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
