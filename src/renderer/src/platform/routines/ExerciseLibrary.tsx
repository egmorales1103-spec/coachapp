import { useId, useState } from 'react';
import type { Exercise } from '../../../../shared/platform/exercises';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { ExerciseDialog } from '../body/ExerciseDialog';
import { FilterSelect } from '../shared/FilterSelect';
import styles from './ExerciseLibrary.module.css';
import {
  EMPTY_LIBRARY_QUERY,
  EQUIPMENT_OPTIONS,
  isLibraryFiltered,
  LEVEL_OPTIONS,
  type LibraryQuery,
  MUSCLE_OPTION_GROUPS,
  searchLibrary,
} from './exercise-library-view';
import { muscleNames } from './routine-view';

type ExerciseLibraryProps = {
  dayName: string | null;
  isFull: boolean;
  timesInDay: ReadonlyMap<string, number>;
  onAdd: (exercise: Exercise) => void;
};

function targetLabel(dayName: string | null, isFull: boolean): string {
  if (dayName === null) return 'Agregá un día para empezar.';
  return isFull
    ? `«${dayName}» ya tiene el máximo de ejercicios.`
    : `Un clic lo agrega a «${dayName}».`;
}

export function ExerciseLibrary({ dayName, isFull, timesInDay, onAdd }: ExerciseLibraryProps) {
  const [query, setQuery] = useState<LibraryQuery>(EMPTY_LIBRARY_QUERY);
  const [shown, setShown] = useState<Exercise | null>(null);
  const searchId = useId();
  const exercises = searchLibrary(query);
  const canAdd = dayName !== null && !isFull;
  const change = (changes: Partial<LibraryQuery>) => setQuery({ ...query, ...changes });

  return (
    <aside className={styles.library} aria-labelledby={`${searchId}-title`}>
      <div className={styles.filters}>
        <div>
          <h2 id={`${searchId}-title`} className={styles.title}>
            Ejercicios
          </h2>
          <p className={styles.target}>{targetLabel(dayName, isFull)}</p>
        </div>
        <div className={styles.search}>
          <Icon name="search" />
          <input
            type="search"
            aria-label="Buscar ejercicio o músculo. Enter agrega el primero de la lista."
            placeholder="Buscar ejercicio o músculo"
            value={query.text}
            onChange={(event) => change({ text: event.target.value })}
            onKeyDown={(event) => {
              const [first] = exercises;
              if (event.key === 'Enter' && first && canAdd && query.text.trim() !== '')
                onAdd(first);
            }}
          />
        </div>
        <FilterSelect
          label="Músculo"
          value={query.muscle}
          options={[{ value: '', label: 'Todos los músculos' }]}
          groups={MUSCLE_OPTION_GROUPS}
          onChange={(muscle) => change({ muscle })}
        />
        <div className={styles.pair}>
          <FilterSelect
            label="Equipo"
            value={query.equipment}
            options={EQUIPMENT_OPTIONS}
            onChange={(equipment) => change({ equipment })}
          />
          <FilterSelect
            label="Nivel"
            value={query.level}
            options={LEVEL_OPTIONS}
            onChange={(level) => change({ level })}
          />
        </div>
      </div>
      {exercises.length === 0 ? (
        <div className={styles.empty}>
          <p role="status">Ningún ejercicio coincide.</p>
          <button
            type="button"
            className={styles.clear}
            onClick={() => setQuery(EMPTY_LIBRARY_QUERY)}
          >
            {isLibraryFiltered(query) ? 'Limpiar filtros' : 'Ver todos'}
          </button>
        </div>
      ) : (
        <ul className={styles.list}>
          {exercises.map((exercise) => {
            const times = timesInDay.get(exercise.id) ?? 0;
            return (
              <li key={exercise.id} className={styles.item}>
                <button
                  type="button"
                  className={styles.exercise}
                  disabled={!canAdd}
                  onClick={() => onAdd(exercise)}
                >
                  <span className={styles.text}>
                    <span className={styles.name}>{exercise.name}</span>
                    <span className={styles.muscles}>{muscleNames(exercise.primary)}</span>
                  </span>
                  {times > 0 && (
                    <span className={styles.times}>
                      <Icon name="check" size={14} label="Ya está en el día" />
                      {times > 1 && times}
                    </span>
                  )}
                  <Icon name="plus" className={styles.plus} />
                </button>
                <IconButton
                  icon="play"
                  label={`Ver cómo se hace ${exercise.name}`}
                  onClick={() => setShown(exercise)}
                />
              </li>
            );
          })}
        </ul>
      )}
      {shown && <ExerciseDialog exercise={shown} onClose={() => setShown(null)} />}
    </aside>
  );
}
