import { useEffect, useMemo, useRef, useState } from 'react';
import { findExercise } from '../../../../shared/platform/exercises';
import type { MuscleId } from '../../../../shared/platform/muscles';
import { IconButton } from '../../components/IconButton';
import { Notice } from '../../components/Notice';
import { exerciseCountLabel } from '../routines/routine-view';
import { AddToRoutineDialog } from './AddToRoutineDialog';
import styles from './BodyScreen.module.css';
import { BodyStage, hasAnimation } from './BodyStage';
import {
  ALL_EXERCISES_TITLE,
  BODY_TITLE,
  musclesByGroup,
  muscleTitle,
  NO_ANIMATION_MESSAGE,
} from './body-view';
import { type ExerciseFilters, ExercisePanel, NO_FILTERS } from './ExercisePanel';
import { ExerciseSheet } from './ExerciseSheet';
import { useBodyModule } from './use-body-module';

const NARROW_QUERY = '(max-width: 1240px)';

export function BodyScreen() {
  const groups = useMemo(musclesByGroup, []);
  const panelRef = useRef<HTMLElement>(null);
  const { state, retry } = useBodyModule();
  const [muscle, setMuscle] = useState<MuscleId | null>(null);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [isListOpen, setIsListOpen] = useState(true);
  const [filters, setFilters] = useState<ExerciseFilters>(NO_FILTERS);
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const exercise = exerciseId ? findExercise(exerciseId) : undefined;
  const panelView = isPanelOpen ? (exerciseId ?? muscleTitle(muscle)) : null;
  const isAnimated = (id: string) => hasAnimation(state, id);

  function openPanel(next: MuscleId | null) {
    setMuscle(next);
    setExerciseId(null);
    setIsPanelOpen(true);
    if (window.matchMedia(NARROW_QUERY).matches) setIsListOpen(false);
  }

  function closePanel() {
    setMuscle(null);
    setExerciseId(null);
    setIsPanelOpen(false);
    setIsListOpen(true);
  }

  useEffect(() => {
    const hasLostFocus = document.activeElement === document.body;
    if (panelView && hasLostFocus) panelRef.current?.querySelector('h2')?.focus();
  }, [panelView]);

  const muscleButton = (id: MuscleId | null, name: string, count: number | null) => (
    <button
      type="button"
      className={styles.muscle}
      aria-pressed={isPanelOpen && muscle === id}
      onClick={() => openPanel(id)}
    >
      <span>{name}</span>
      {count !== null && (
        <span className={styles.count} title={exerciseCountLabel(count)}>
          {count}
        </span>
      )}
    </button>
  );

  return (
    <section
      className={styles.screen}
      aria-labelledby="body-title"
      data-list={isListOpen || undefined}
    >
      <header className={styles.header}>
        <IconButton
          icon="panel-left"
          label={isListOpen ? 'Ocultar la lista de músculos' : 'Mostrar la lista de músculos'}
          aria-expanded={isListOpen}
          onClick={() => setIsListOpen(!isListOpen)}
        />
        <h1 id="body-title">{BODY_TITLE}</h1>
      </header>
      {isListOpen && (
        <nav className={styles.muscles} aria-label="Músculos">
          {muscleButton(null, ALL_EXERCISES_TITLE, null)}
          {groups.map((group) => (
            <section key={group.id} aria-label={group.name}>
              <h2>{group.name}</h2>
              <ul>
                {group.muscles.map(({ id, name, exerciseCount }) => (
                  <li key={id}>{muscleButton(id, name, exerciseCount)}</li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
      )}

      <div className={styles.stage}>
        <BodyStage
          state={state}
          exerciseId={exerciseId}
          selectedMuscle={muscle}
          onSelectMuscle={(next) => (next ? openPanel(next) : closePanel())}
          onRetry={retry}
        />
        {message && (
          <div className={styles.message}>
            <Notice tone="success" title={message} />
          </div>
        )}
      </div>

      {isPanelOpen && (
        <aside ref={panelRef} className={styles.panel} aria-label="Ejercicios">
          <div className={styles.close}>
            <IconButton icon="x" label="Cerrar y ver todo el cuerpo" onClick={closePanel} />
          </div>
          {exercise ? (
            <ExerciseSheet
              exercise={exercise}
              backLabel={muscleTitle(muscle)}
              note={
                state.status === 'ready' && !isAnimated(exercise.id) ? NO_ANIMATION_MESSAGE : null
              }
              onBack={() => setExerciseId(null)}
              onSelectMuscle={openPanel}
              onAddToRoutine={() => {
                setMessage(null);
                setIsAdding(true);
              }}
            />
          ) : (
            <ExercisePanel
              muscle={muscle}
              filters={filters}
              isAnimated={isAnimated}
              onFilter={setFilters}
              onOpen={({ id }) => {
                setMessage(null);
                setExerciseId(id);
              }}
            />
          )}
        </aside>
      )}
      {isAdding && exercise && (
        <AddToRoutineDialog
          exercise={exercise}
          onClose={() => setIsAdding(false)}
          onAdded={(text) => {
            setIsAdding(false);
            setMessage(text);
          }}
        />
      )}
    </section>
  );
}
