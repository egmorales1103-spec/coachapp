import {
  EVENT_LIMITS,
  type LoggedSet,
  type WorkoutEvent,
} from '../../shared/platform/client-events';
import type { RoutineDay, RoutineExercise } from '../../shared/platform/programs';
import type { PublishedRoutine } from '../../shared/platform/snapshot';
import type { IsoDate } from '../../shared/rules/date';

export const LOAD_STEP_GRAMS = 2_500;
export const REST_STEP_SECONDS = 15;

export interface SetDraft {
  reps: number;
  loadGrams: number | null;
}

export interface Rest {
  endsAt: number;
  totalMs: number;
}

export type WorkoutStep =
  | { type: 'set'; entryId: string; setNumber: number }
  | { type: 'skip'; entryId: string };

export interface WorkoutRevision {
  version: number;
  writer: string;
}

export const isSameRevision = (
  first: WorkoutRevision | null,
  second: WorkoutRevision | null,
): boolean => first?.version === second?.version && first?.writer === second?.writer;

export interface WorkoutSession {
  id: string;
  revision: WorkoutRevision;
  routineId: string;
  routineName: string;
  dayId: string;
  dayName: string;
  performedOn: IsoDate;
  startedAt: string;
  entries: RoutineExercise[];
  references: Record<string, LoggedSet[]>;
  currentEntryId: string;
  draft: SetDraft;
  sets: LoggedSet[];
  steps: WorkoutStep[];
  rest: Rest | null;
  isEndedEarly: boolean;
}

export type WorkoutAction =
  | { type: 'change-draft'; draft: Partial<SetDraft> }
  | { type: 'log-set'; now: number }
  | { type: 'undo' }
  | { type: 'skip-exercise' }
  | { type: 'go-to'; entryId: string }
  | { type: 'extend-rest'; seconds: number; now: number }
  | { type: 'finish-rest' }
  | { type: 'end-early' }
  | { type: 'resume' };

export type WorkoutStage = 'set' | 'rest' | 'summary';

export const setsOf = (session: WorkoutSession, entryId: string): LoggedSet[] =>
  session.sets.filter((set) => set.entryId === entryId);

const isSkipped = (session: WorkoutSession, entryId: string): boolean =>
  session.steps.some((step) => step.type === 'skip' && step.entryId === entryId);

const isComplete = (session: WorkoutSession, entry: RoutineExercise): boolean =>
  setsOf(session, entry.id).length >= entry.sets;

const isResolved = (session: WorkoutSession, entry: RoutineExercise): boolean =>
  isComplete(session, entry) || isSkipped(session, entry.id);

export type EntryStatus = 'done' | 'skipped' | 'current' | 'waiting';

export function entryStatus(session: WorkoutSession, entry: RoutineExercise): EntryStatus {
  if (isComplete(session, entry)) return 'done';
  if (isSkipped(session, entry.id)) return 'skipped';
  return entry.id === session.currentEntryId ? 'current' : 'waiting';
}

export function currentEntry(session: WorkoutSession): RoutineExercise {
  const entry = session.entries.find(({ id }) => id === session.currentEntryId);
  if (!entry) throw new Error('El entrenamiento no tiene el ejercicio actual');
  return entry;
}

function nextEntry(session: WorkoutSession): RoutineExercise | null {
  const position = session.entries.findIndex(({ id }) => id === session.currentEntryId);
  const inOrder = [...session.entries.slice(position), ...session.entries.slice(0, position)];
  return inOrder.find((entry) => !isResolved(session, entry)) ?? null;
}

export const plannedSets = (entries: readonly RoutineExercise[]): number =>
  Math.min(
    EVENT_LIMITS.setsPerWorkout,
    entries.reduce((total, entry) => total + entry.sets, 0),
  );

export function stageOf(session: WorkoutSession): WorkoutStage {
  const isFull = session.sets.length >= EVENT_LIMITS.setsPerWorkout;
  if (session.isEndedEarly || isFull || nextEntry(session) === null) return 'summary';
  return session.rest ? 'rest' : 'set';
}

const EXACT_LOAD =
  /^(?:(?:empez[aá]|empieza|empezar|comenz[aá]) con )?(\d{1,3}(?:[.,]\d{1,2})?) ?(?:kg|kilos?)\.?$/i;

export function loadFromHint(hint: string): number | null {
  const [, kilos] = EXACT_LOAD.exec(hint.trim().replace(/\s+/g, ' ')) ?? [];
  if (!kilos) return null;
  const grams = Math.round(Number(kilos.replace(',', '.')) * 1000);
  return grams > 0 ? grams : null;
}

export const referenceSet = (
  session: WorkoutSession,
  entry: RoutineExercise,
  setNumber: number,
): LoggedSet | null => {
  const reference = session.references[entry.id] ?? [];
  return reference.find((set) => set.setNumber === setNumber) ?? reference.at(-1) ?? null;
};

function draftFor(session: WorkoutSession, entry: RoutineExercise): SetDraft {
  const done = setsOf(session, entry.id);
  const source = done.at(-1) ?? referenceSet(session, entry, done.length + 1);
  return source
    ? { reps: source.reps, loadGrams: source.loadGrams }
    : { reps: entry.repsMax, loadGrams: loadFromHint(entry.loadHint) };
}

function moveTo(session: WorkoutSession, entry: RoutineExercise): WorkoutSession {
  const moved = { ...session, currentEntryId: entry.id };
  return { ...moved, draft: draftFor(moved, entry) };
}

interface StartOptions {
  id: string;
  routine: PublishedRoutine;
  day: RoutineDay;
  now: Date;
  today: IsoDate;
  references: Record<string, LoggedSet[]>;
}

export function startWorkout(options: StartOptions): WorkoutSession {
  const { routine, day } = options;
  const [first] = day.exercises;
  if (!first) throw new Error('El día no tiene ejercicios');
  const session: WorkoutSession = {
    id: options.id,
    revision: { version: 0, writer: '' },
    routineId: routine.id,
    routineName: routine.name,
    dayId: day.id,
    dayName: day.name,
    performedOn: options.today,
    startedAt: options.now.toISOString(),
    entries: day.exercises,
    references: options.references,
    currentEntryId: first.id,
    draft: { reps: first.repsMax, loadGrams: null },
    sets: [],
    steps: [],
    rest: null,
    isEndedEarly: false,
  };
  return moveTo(session, first);
}

const clamp = (value: number, max: number): number => Math.min(max, Math.max(0, Math.round(value)));

function changeDraft(session: WorkoutSession, changes: Partial<SetDraft>): WorkoutSession {
  const { reps, loadGrams } = { ...session.draft, ...changes };
  return {
    ...session,
    draft: {
      reps: clamp(reps, EVENT_LIMITS.reps),
      loadGrams: loadGrams === null ? null : clamp(loadGrams, EVENT_LIMITS.loadGrams),
    },
  };
}

function logSet(session: WorkoutSession, now: number): WorkoutSession {
  if (stageOf(session) === 'summary') return session;
  const entry = currentEntry(session);
  const setNumber = setsOf(session, entry.id).length + 1;
  const set: LoggedSet = {
    entryId: entry.id,
    exerciseId: entry.exerciseId,
    setNumber,
    reps: session.draft.reps,
    loadGrams: session.draft.loadGrams,
    doneAt: new Date(now).toISOString(),
  };
  const logged: WorkoutSession = {
    ...session,
    sets: [...session.sets, set],
    steps: [...session.steps, { type: 'set', entryId: entry.id, setNumber }],
    rest: null,
  };
  const next = nextEntry(logged);
  if (!next) return logged;
  const totalMs = entry.restSeconds * 1000;
  const rest = totalMs > 0 ? { endsAt: now + totalMs, totalMs } : null;
  return { ...moveTo(logged, next), rest };
}

function undo(session: WorkoutSession): WorkoutSession {
  if (session.isEndedEarly) return { ...session, isEndedEarly: false };
  const step = session.steps.at(-1);
  const entry = session.entries.find(({ id }) => id === step?.entryId);
  if (!step || !entry) return session;
  const reverted = { ...session, steps: session.steps.slice(0, -1), rest: null };
  if (step.type === 'skip') return moveTo(reverted, entry);
  const removed = session.sets.find(
    (set) => set.entryId === step.entryId && set.setNumber === step.setNumber,
  );
  const withoutSet = moveTo(
    { ...reverted, sets: session.sets.filter((set) => set !== removed) },
    entry,
  );
  return removed
    ? { ...withoutSet, draft: { reps: removed.reps, loadGrams: removed.loadGrams } }
    : withoutSet;
}

function skipExercise(session: WorkoutSession): WorkoutSession {
  const entry = currentEntry(session);
  if (isResolved(session, entry)) return session;
  const skipped: WorkoutSession = {
    ...session,
    steps: [...session.steps, { type: 'skip', entryId: entry.id }],
    rest: null,
  };
  const next = nextEntry(skipped);
  return next ? moveTo(skipped, next) : skipped;
}

function goTo(session: WorkoutSession, entryId: string): WorkoutSession {
  const entry = session.entries.find(({ id }) => id === entryId);
  if (!entry || isComplete(session, entry)) return session;
  const steps = session.steps.filter((step) => step.type !== 'skip' || step.entryId !== entryId);
  return moveTo({ ...session, steps, rest: null, isEndedEarly: false }, entry);
}

function extendRest(session: WorkoutSession, seconds: number, now: number): WorkoutSession {
  if (!session.rest) return session;
  const change = seconds * 1000;
  const endsAt = Math.max(now, session.rest.endsAt + change);
  const totalMs = Math.max(session.rest.totalMs + change, endsAt - now);
  return { ...session, rest: { endsAt, totalMs } };
}

export function applyWorkoutAction(session: WorkoutSession, action: WorkoutAction): WorkoutSession {
  switch (action.type) {
    case 'change-draft':
      return changeDraft(session, action.draft);
    case 'log-set':
      return logSet(session, action.now);
    case 'undo':
      return undo(session);
    case 'skip-exercise':
      return skipExercise(session);
    case 'go-to':
      return goTo(session, action.entryId);
    case 'extend-rest':
      return extendRest(session, action.seconds, action.now);
    case 'finish-rest':
      return { ...session, rest: null };
    case 'end-early':
      return { ...session, isEndedEarly: true, rest: null };
    case 'resume':
      return { ...session, isEndedEarly: false };
  }
}

export function toWorkoutEvent(session: WorkoutSession, now: Date): WorkoutEvent {
  const startedAt = Date.parse(session.startedAt);
  const setTimes = session.sets.map(({ doneAt }) => Date.parse(doneAt));
  const finishedAt = Math.max(startedAt, ...(setTimes.length > 0 ? setTimes : [now.getTime()]));
  return {
    type: 'workout',
    id: session.id,
    routineId: session.routineId,
    routineName: session.routineName,
    dayId: session.dayId,
    dayName: session.dayName,
    performedOn: session.performedOn,
    startedAt: session.startedAt,
    finishedAt: new Date(finishedAt).toISOString(),
    plannedSets: plannedSets(session.entries),
    sets: session.sets,
  };
}
