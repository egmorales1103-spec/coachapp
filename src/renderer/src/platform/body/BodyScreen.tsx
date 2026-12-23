import { useMemo, useState } from 'react';
import type { MuscleId } from '../../../../shared/platform/muscles';
import { findMuscle } from '../../../../shared/platform/muscles';
import { Button } from '../../components/Button';
import { Notice } from '../../components/Notice';
import {
  EQUIPMENT_OPTIONS,
  equipmentLabel,
  LEVEL_OPTIONS,
  levelLabel,
} from '../routines/exercise-library-view';
import { exerciseCountLabel } from '../routines/routine-view';
import { FilterSelect } from '../shared/FilterSelect';
import { AddToRoutineDialog } from './AddToRoutineDialog';
import styles from './BodyScreen.module.css';
import { BodyViewerSlot } from './BodyViewerSlot';
import { BODY_TITLE, exercisesForMuscle, musclesByGroup, muscleTitle } from './body-view';
import { ExerciseSheet } from './ExerciseSheet';

export function BodyScreen() {
  const groups = useMemo(musclesByGroup, []);
  const [muscle, setMuscle] = useState<MuscleId | null>(null);
  const [equipment, setEquipment] = useState('');
  const [level, setLevel] = useState('');
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const entries = exercisesForMuscle(muscle, equipment, level);
  const selected = (entries.find(({ exercise }) => exercise.id === exerciseId) ?? entries[0])
    ?.exercise;

  function clearFilters() {
    setEquipment('');
    setLevel('');
  }

  const muscleButton = (id: MuscleId | null, name: string, count: number | null) => (
    <button
      type="button"
      className={styles.muscle}
      aria-pressed={muscle === id}
      onClick={() => setMuscle(id)}
    >
      <span>{name}</span>
      {count !== null && (
        <span className={styles.muscleCount} title={exerciseCountLabel(count)}>
          {count}
        </span>
      )}
    </button>
  );

  return (
    <section className={styles.screen} aria-labelledby="body-title">
      <header className={styles.header}>
        <h1 id="body-title">{BODY_TITLE}</h1>
        <div className={styles.filters}>
          <FilterSelect
            label="Equipo"
            value={equipment}
            options={EQUIPMENT_OPTIONS}
            onChange={setEquipment}
          />
          <FilterSelect label="Nivel" value={level} options={LEVEL_OPTIONS} onChange={setLevel} />
        </div>
      </header>
      {message && <Notice tone="success" title={message} />}
      <BodyViewerSlot selectedMuscle={muscle} onSelectMuscle={setMuscle} />

      <div className={styles.explorer}>
        <nav className={styles.muscles} aria-label="Músculos">
          {muscleButton(null, 'Todos', null)}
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

        <div className={styles.results}>
          <section className={styles.list} aria-labelledby="body-list-title">
            <div className={styles.listHeader}>
              <h2 id="body-list-title">{muscleTitle(muscle)}</h2>
              <p role="status">
                {muscle ? findMuscle(muscle)?.action : exerciseCountLabel(entries.length)}
              </p>
            </div>
            {entries.length === 0 ? (
              <div className={styles.empty}>
                <p>No hay ejercicios con estos filtros.</p>
                {(equipment !== '' || level !== '') && (
                  <Button onClick={clearFilters}>Limpiar filtros</Button>
                )}
              </div>
            ) : (
              <ul>
                {entries.map(({ exercise, role }) => (
                  <li key={exercise.id}>
                    <button
                      type="button"
                      className={styles.exercise}
                      aria-pressed={exercise.id === selected?.id}
                      onClick={() => setExerciseId(exercise.id)}
                    >
                      <span>{exercise.name}</span>
                      <span className={styles.exerciseDetail}>
                        {role === 'secondary'
                          ? 'Trabaja como apoyo'
                          : `${equipmentLabel(exercise)} · ${levelLabel(exercise)}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {selected && (
            <ExerciseSheet
              exercise={selected}
              selectedMuscle={muscle}
              onSelectMuscle={(id) => {
                setExerciseId(selected.id);
                setMuscle(id);
              }}
              onAddToRoutine={() => {
                setMessage(null);
                setIsAdding(true);
              }}
            />
          )}
        </div>
      </div>
      {isAdding && selected && (
        <AddToRoutineDialog
          exercise={selected}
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
