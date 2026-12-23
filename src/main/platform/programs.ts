import { readOwnField } from '../../shared/own-field';
import type { Program } from '../../shared/platform/coach-ipc';
import { readRecord, readText, toResult } from '../../shared/platform/input';
import {
  PROGRAM_LIMITS,
  type ProgramDraft,
  parseProgramDraft,
  readProgramKind,
} from '../../shared/platform/programs';
import { fail, ok, type Result } from '../../shared/result';
import { findContactById } from '../contacts/repository';
import {
  accessDisabled,
  contactNotFound,
  loading,
  type PlatformContext,
  readPositiveId,
  saving,
} from './context';
import {
  archiveDietOf,
  archiveProgram,
  findProgram,
  insertProgram,
  listAssignedPrograms,
  listTemplates,
  type ProgramRow,
  toProgram,
  updateProgramContent,
} from './programs-repository';

const programNotFound = () => fail('program-not-found', 'No se encontró la rutina o la dieta.');

const routineLimitReached = () =>
  fail(
    'routine-limit',
    `Esta persona ya tiene ${PROGRAM_LIMITS.assignedRoutines} rutinas. Quitale una antes de asignar otra.`,
  );

function withNewIds(draft: ProgramDraft, createId: () => string): ProgramDraft {
  if (draft.kind === 'diet') {
    const meals = draft.body.meals.map((meal) => ({ ...meal, id: createId() }));
    return { ...draft, body: { ...draft.body, meals } };
  }
  const days = draft.body.days.map((day) => ({
    ...day,
    id: createId(),
    exercises: day.exercises.map((exercise) => ({ ...exercise, id: createId() })),
  }));
  return { ...draft, body: { days } };
}

function draftOf(row: ProgramRow): ProgramDraft {
  const program = toProgram(row);
  return program.kind === 'routine'
    ? { kind: program.kind, name: program.name, body: program.body }
    : { kind: program.kind, name: program.name, body: program.body };
}

function addToContact(
  context: PlatformContext,
  contactId: number,
  draft: ProgramDraft,
): Result<Program> {
  const { db } = context;
  if (findContactById(db, contactId) === undefined) return contactNotFound();
  const at = context.now().toISOString();
  if (draft.kind === 'diet') {
    archiveDietOf(db, contactId, at);
  } else {
    const routines = listAssignedPrograms(db, contactId).filter(({ kind }) => kind === 'routine');
    if (routines.length >= PROGRAM_LIMITS.assignedRoutines) return routineLimitReached();
  }
  return ok(insertProgram(db, { uid: context.createId(), draft, contactId, at }));
}

function findEditableProgram(context: PlatformContext, id: number): Result<ProgramRow> {
  const row = findProgram(context.db, id);
  if (row === undefined) return programNotFound();
  if (row.contact_id !== null && !context.isEnabled) return accessDisabled();
  return row.archived_at === null ? ok(row) : programNotFound();
}

export function listProgramsHandler(context: PlatformContext, input: unknown): Result<Program[]> {
  return loading('programs:list', context, () => {
    const kind = toResult(() => readProgramKind(readOwnField(input, 'kind')));
    return kind.ok ? ok(listTemplates(context.db, kind.value)) : kind;
  });
}

export function createProgramHandler(context: PlatformContext, input: unknown): Result<Program> {
  const isForContact = (readOwnField(input, 'contactId') ?? null) !== null;
  if (isForContact && !context.isEnabled) return accessDisabled();
  return saving('programs:create', context, () => {
    const draft = parseProgramDraft(input);
    if (!draft.ok) return draft;
    if (isForContact) {
      const contactId = readPositiveId(input, 'contactId');
      return contactId.ok ? addToContact(context, contactId.value, draft.value) : contactId;
    }
    return ok(
      insertProgram(context.db, {
        uid: context.createId(),
        draft: draft.value,
        contactId: null,
        at: context.now().toISOString(),
      }),
    );
  });
}

export function updateProgramHandler(context: PlatformContext, input: unknown): Result<Program> {
  return saving('programs:update', context, () => {
    const id = readPositiveId(input, 'id');
    if (!id.ok) return id;
    const current = findEditableProgram(context, id.value);
    if (!current.ok) return current;
    const draft = parseProgramDraft(input);
    if (!draft.ok) return draft;
    if (draft.value.kind !== current.value.kind) {
      return fail(
        'program-kind-changed',
        'Una rutina no se puede convertir en dieta, ni al revés.',
      );
    }
    return ok(updateProgramContent(context.db, id.value, draft.value, context.now().toISOString()));
  });
}

export function archiveProgramHandler(context: PlatformContext, input: unknown): Result<null> {
  return saving('programs:archive', context, () => {
    const id = readPositiveId(input, 'id');
    if (!id.ok) return id;
    const row = findProgram(context.db, id.value);
    if (row === undefined) return programNotFound();
    if (row.contact_id !== null && !context.isEnabled) return accessDisabled();
    archiveProgram(context.db, id.value, context.now().toISOString());
    return ok(null);
  });
}

export function assignProgramHandler(context: PlatformContext, input: unknown): Result<Program> {
  if (!context.isEnabled) return accessDisabled();
  return saving('programs:assign', context, () => {
    const id = readPositiveId(input, 'id');
    if (!id.ok) return id;
    const contactId = readPositiveId(input, 'contactId');
    if (!contactId.ok) return contactId;
    const source = findEditableProgram(context, id.value);
    if (!source.ok) return source;
    const copy = withNewIds(draftOf(source.value), context.createId);
    return addToContact(context, contactId.value, copy);
  });
}

export function saveProgramAsTemplateHandler(
  context: PlatformContext,
  input: unknown,
): Result<Program> {
  return saving('programs:saveAsTemplate', context, () => {
    const id = readPositiveId(input, 'id');
    if (!id.ok) return id;
    const name = toResult(() =>
      readText(readOwnField(readRecord(input, 'Plantilla'), 'name'), {
        label: 'Nombre',
        max: PROGRAM_LIMITS.name,
        required: true,
      }),
    );
    if (!name.ok) return name;
    const source = findEditableProgram(context, id.value);
    if (!source.ok) return source;
    const draft = withNewIds({ ...draftOf(source.value), name: name.value }, context.createId);
    return ok(
      insertProgram(context.db, {
        uid: context.createId(),
        draft,
        contactId: null,
        at: context.now().toISOString(),
      }),
    );
  });
}
