import { useState } from 'react';
import type { Exercise } from '../../shared/platform/exercises';
import { findMuscle, type Muscle } from '../../shared/platform/muscles';
import { ExerciseSheet, equipmentNames, levelName } from '../exercises/ExerciseSheet';
import { countOf } from '../format';
import { useMediaQuery, WIDE_QUERY } from '../shell/client-context';
import { goTo } from '../shell/route';
import { ScreenHeader } from '../shell/ScreenHeader';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { PillGroup } from '../ui/PillGroup';
import { ActionRow, LinkRow } from '../ui/Row';
import { BackLink, SplitView } from '../ui/SplitView';
import { List, Section } from '../ui/Surface';
import styles from './BodyScreen.module.css';
import { BodyStage } from './BodyStage';
import {
  type BodyFilter,
  EQUIPMENT_OPTIONS,
  exercisesFor,
  LEVEL_OPTIONS,
  muscleGroups,
  NO_FILTER,
  splitByRole,
} from './muscle-view';

interface FilterProps {
  filter: BodyFilter;
  onChange: (filter: BodyFilter) => void;
}

function Filters({ filter, onChange }: FilterProps) {
  return (
    <div className={styles.filters}>
      <PillGroup
        label="Qué tenés a mano"
        options={EQUIPMENT_OPTIONS}
        value={filter.equipment}
        onChange={(equipment) => onChange({ ...filter, equipment })}
      />
      <PillGroup
        label="Nivel"
        options={LEVEL_OPTIONS}
        value={filter.level}
        onChange={(level) => onChange({ ...filter, level })}
      />
    </div>
  );
}

function MuscleList({ filter, selected }: { filter: BodyFilter; selected: Muscle | null }) {
  return muscleGroups(filter).map((group) => (
    <Section key={group.id} title={group.name}>
      <List>
        {group.muscles.map(({ muscle, exerciseCount }) => (
          <LinkRow
            key={muscle.id}
            href={`#/cuerpo/${muscle.id}`}
            isSelected={muscle.id === selected?.id}
            title={muscle.name}
            detail={
              exerciseCount === 0
                ? 'Ninguno con ese filtro'
                : countOf(exerciseCount, 'ejercicio', 'ejercicios')
            }
          />
        ))}
      </List>
    </Section>
  ));
}

function ExerciseList({
  title,
  exercises,
  onOpen,
}: {
  title: string;
  exercises: readonly Exercise[];
  onOpen: (exercise: Exercise) => void;
}) {
  if (exercises.length === 0) return null;
  return (
    <Section title={title}>
      <List>
        {exercises.map((exercise) => (
          <ActionRow
            key={exercise.id}
            opensDialog
            onSelect={() => onOpen(exercise)}
            title={exercise.name}
            detail={`${levelName(exercise)} · Con ${equipmentNames(exercise)}`}
          />
        ))}
      </List>
    </Section>
  );
}

function MuscleExercises({ muscle, filter, onChange }: { muscle: Muscle } & FilterProps) {
  const [opened, setOpened] = useState<Exercise | null>(null);
  const { main, support } = splitByRole(exercisesFor(muscle.id, filter), muscle.id);
  return (
    <div className={styles.exercises}>
      {main.length + support.length === 0 && (
        <EmptyState
          icon="dumbbell"
          title="Ninguno con ese filtro"
          detail={`Hay ejercicios para ${muscle.name.toLocaleLowerCase('es-CR')} con otro equipo o nivel.`}
          action={<Button onClick={() => onChange(NO_FILTER)}>Quitar filtros</Button>}
        />
      )}
      <ExerciseList title="Lo trabajan directo" exercises={main} onOpen={setOpened} />
      <ExerciseList title="También lo usan" exercises={support} onOpen={setOpened} />
      {opened && <ExerciseSheet exerciseId={opened.id} onClose={() => setOpened(null)} />}
    </div>
  );
}

export function BodyScreen({ muscleId }: { muscleId: string | null }) {
  const [filter, setFilter] = useState(NO_FILTER);
  const isWide = useMediaQuery(WIDE_QUERY);
  const chosen = muscleId ? (findMuscle(muscleId) ?? null) : null;
  const filters = <Filters filter={filter} onChange={setFilter} />;
  const stage = (
    <BodyStage
      selectedMuscle={chosen?.id ?? null}
      onSelectMuscle={(muscle) => goTo('cuerpo', muscle ?? undefined)}
    />
  );

  if (isWide) {
    const shown = chosen ?? findMuscle('pectoralis-major') ?? null;
    return (
      <>
        <ScreenHeader title="Cuerpo" subtitle="Elegí un músculo y mirá con qué se trabaja." />
        {filters}
        <SplitView
          list={<MuscleList filter={filter} selected={shown} />}
          detail={
            <>
              {stage}
              {shown && (
                <div className={styles.muscle}>
                  <h2>{shown.name}</h2>
                  <p>{shown.action}</p>
                  <MuscleExercises muscle={shown} filter={filter} onChange={setFilter} />
                </div>
              )}
            </>
          }
        />
      </>
    );
  }
  return (
    <>
      {chosen && <BackLink href="#/cuerpo" label="Cuerpo" />}
      <ScreenHeader
        key={chosen?.id ?? 'list'}
        title={chosen?.name ?? 'Cuerpo'}
        subtitle={chosen?.action ?? 'Elegí un músculo y mirá con qué se trabaja.'}
      />
      <div key="stage" className={styles.phoneStage}>
        {stage}
      </div>
      {chosen ? (
        <MuscleExercises muscle={chosen} filter={filter} onChange={setFilter} />
      ) : (
        <>
          {filters}
          <div className={styles.groups}>
            <MuscleList filter={filter} selected={null} />
          </div>
        </>
      )}
    </>
  );
}
