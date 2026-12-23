import { randomUUID } from 'node:crypto';

const HISTORY_DAYS = 28;
const BATCH_SIZE = 50;
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const SECONDS_PER_REPETITION = 4;
const GRAMS_PER_KILOGRAM = 1000;
const WEEKLY_PROGRESS_GRAMS = 1250;
const CONSENT_VERSION = 1;
const SPACE_HEADER = 'x-coachdesk-space';

const pad = (value) => String(value).padStart(2, '0');
const isoDate = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const weekdayOf = (date) => date.getDay() || 7;

function dayAt(daysAgo, hour, minute = 0) {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hour, minute);
}

function workoutOn(daysAgo, routine, skipsLastSet) {
  const start = dayAt(daysAgo, 18, 5);
  const day = routine.body.days.find(({ weekdays }) => weekdays.includes(weekdayOf(start)));
  if (!day) return null;
  const weeksOfProgress = Math.floor((HISTORY_DAYS - daysAgo) / 7);
  let clock = start.getTime() + 5 * MINUTE_MS;
  const planned = day.exercises.flatMap((exercise) => {
    const kilograms = Number(/^\d+/.exec(exercise.loadHint)?.[0] ?? 0);
    const loadGrams =
      kilograms === 0
        ? null
        : kilograms * GRAMS_PER_KILOGRAM - (3 - weeksOfProgress) * WEEKLY_PROGRESS_GRAMS;
    return Array.from({ length: exercise.sets }, (_, index) => {
      const reps = Math.max(exercise.repsMin, exercise.repsMax - index);
      clock += (reps * SECONDS_PER_REPETITION + exercise.restSeconds) * 1000;
      return {
        entryId: exercise.id,
        exerciseId: exercise.exerciseId,
        setNumber: index + 1,
        reps,
        loadGrams,
        doneAt: new Date(clock).toISOString(),
      };
    });
  });
  return {
    type: 'workout',
    id: randomUUID(),
    routineId: routine.id,
    routineName: routine.name,
    dayId: day.id,
    dayName: day.name,
    performedOn: isoDate(start),
    startedAt: start.toISOString(),
    finishedAt: new Date(clock + MINUTE_MS).toISOString(),
    plannedSets: planned.length,
    sets: skipsLastSet ? planned.slice(0, -1) : planned,
  };
}

function mealsOn(daysAgo, diet, skipsOne) {
  const date = dayAt(daysAgo, 12);
  const meals = diet.body.meals.filter(
    ({ weekdays }) => weekdays.length === 0 || weekdays.includes(weekdayOf(date)),
  );
  return (skipsOne ? meals.slice(0, -1) : meals).map((meal) => {
    const [hour, minute] = (meal.time ?? '12:00').split(':').map(Number);
    return {
      type: 'meal-check',
      id: randomUUID(),
      dietId: diet.id,
      mealId: meal.id,
      mealName: meal.name,
      checkedOn: isoDate(date),
      isDone: true,
      changedAt: dayAt(daysAgo, hour, minute + 20).toISOString(),
    };
  });
}

function historyOf({ routines, diet, plans }, { restEvery, asksPlan }) {
  const [routine] = routines;
  const events = [];
  for (let daysAgo = HISTORY_DAYS; daysAgo >= 1; daysAgo -= 1) {
    const rests = daysAgo % restEvery === 0;
    if (diet) events.push(...mealsOn(daysAgo, diet, daysAgo % 4 === 0));
    const workout = routine && !rests ? workoutOn(daysAgo, routine, daysAgo % 5 === 0) : null;
    if (workout) events.push(workout);
  }
  const plan = asksPlan ? plans.at(-1) : undefined;
  if (plan) {
    events.push({
      type: 'plan-request',
      id: randomUUID(),
      planId: plan.id,
      planName: plan.name,
      requestedAt: new Date(Date.now() - DAY_MS).toISOString(),
    });
  }
  return events;
}

function connect(serverUrl) {
  const headers = { Origin: new URL(serverUrl).origin };
  return async (path, body) => {
    const response = await fetch(new URL(path, serverUrl), {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new Error(`${path} respondió ${response.status}`);
    const [cookie] = response.headers.getSetCookie();
    if (cookie) headers.Cookie = cookie.split(';')[0];
    const answer = await response.json();
    if (answer.spaceId) headers[SPACE_HEADER] = answer.spaceId;
    return answer;
  };
}

export async function loadHistory(serverUrl, { name, code, history }) {
  try {
    const call = connect(serverUrl);
    await call('/api/client/redeem', { code });
    await call('/api/client/consent', { version: CONSENT_VERSION });
    const { published } = await call('/api/client/me');
    if (!published) throw new Error('todavía no tiene nada publicado');
    const events = historyOf(published.snapshot, history);
    for (let index = 0; index < events.length; index += BATCH_SIZE) {
      await call('/api/client/events', { events: events.slice(index, index + BATCH_SIZE) });
    }
    await call('/api/client/logout', {});
  } catch (error) {
    throw new Error(`No se pudo cargar el historial ficticio de ${name}: ${error.message}`, {
      cause: error,
    });
  }
}
