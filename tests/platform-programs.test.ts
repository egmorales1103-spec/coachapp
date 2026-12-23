import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppDatabase } from '../src/main/db/open';
import { createPlatformContext, type PlatformContext } from '../src/main/platform/context';
import {
  archiveProgramHandler,
  assignProgramHandler,
  createProgramHandler,
  listProgramsHandler,
  saveProgramAsTemplateHandler,
  updateProgramHandler,
} from '../src/main/platform/programs';
import { getClientSpaceHandler } from '../src/main/platform/queries';
import {
  addClients,
  type Clients,
  codeOf,
  dietDraft,
  enabledContext,
  giveDiet,
  giveRoutine,
  routineDraft,
  unwrap,
} from './support/platform-fixtures';
import { openTestDatabase } from './support/test-database';

let db: AppDatabase;
let context: PlatformContext;
let clients: Clients;

const spaceOf = (contactId: number) => unwrap(getClientSpaceHandler(context, { contactId }));
const programCount = () => db.prepare('SELECT COUNT(*) FROM programs').pluck().get();

beforeEach(() => {
  db = openTestDatabase();
  clients = addClients(db);
  context = enabledContext(db);
});

afterEach(() => {
  db.close();
});

describe('plantillas', () => {
  it('crea, lista por tipo en orden alfabético, edita y archiva', () => {
    const second = unwrap(createProgramHandler(context, routineDraft('Tren superior')));
    unwrap(createProgramHandler(context, routineDraft('Ábdomen')));
    unwrap(createProgramHandler(context, dietDraft()));
    const names = () =>
      unwrap(listProgramsHandler(context, { kind: 'routine' })).map(({ name }) => name);
    expect(names()).toEqual(['Ábdomen', 'Tren superior']);
    unwrap(updateProgramHandler(context, { ...routineDraft('Piernas'), id: second.id }));
    expect(names()).toEqual(['Ábdomen', 'Piernas']);
    unwrap(archiveProgramHandler(context, { id: second.id }));
    unwrap(archiveProgramHandler(context, { id: second.id }));
    expect(names()).toEqual(['Ábdomen']);
    expect(codeOf(updateProgramHandler(context, { ...routineDraft(), id: second.id }))).toBe(
      'program-not-found',
    );
  });

  it('rechaza datos inválidos, otro tipo y programas que no existen sin guardar nada', () => {
    const routine = unwrap(createProgramHandler(context, routineDraft()));
    expect(codeOf(createProgramHandler(context, { ...routineDraft(), name: '' }))).toBe(
      'text-empty',
    );
    expect(codeOf(createProgramHandler(context, null))).toBe('not-object');
    expect(codeOf(listProgramsHandler(context, { kind: 'otro' }))).toBe('program-kind-invalid');
    expect(codeOf(updateProgramHandler(context, { ...dietDraft(), id: routine.id }))).toBe(
      'program-kind-changed',
    );
    expect(codeOf(archiveProgramHandler(context, { id: 99 }))).toBe('program-not-found');
    expect(codeOf(archiveProgramHandler(context, { id: '1' }))).toBe('id-invalid');
    expect(programCount()).toBe(1);
  });
});

describe('asignar', () => {
  it('copia con identificadores nuevos: editar la copia no toca la plantilla', () => {
    const template = unwrap(createProgramHandler(context, routineDraft()));
    const copy = unwrap(assignProgramHandler(context, { id: template.id, contactId: clients.ana }));
    expect(copy).toMatchObject({ contactId: clients.ana, name: template.name });
    const idsIn = (program: unknown): string[] =>
      JSON.stringify(program).match(/[0-9a-f]{8}-[0-9a-f-]{27}/g) ?? [];
    expect(idsIn(copy).some((id) => idsIn(template).includes(id))).toBe(false);
    unwrap(updateProgramHandler(context, { ...routineDraft('Solo de Ana'), id: copy.id }));
    expect(unwrap(listProgramsHandler(context, { kind: 'routine' }))).toEqual([template]);
    expect(spaceOf(clients.ana).routines.map(({ name }) => name)).toEqual(['Solo de Ana']);
    expect(spaceOf(clients.beto).routines).toEqual([]);
  });

  it('deja una sola dieta y no pasa de cinco rutinas', () => {
    giveDiet(context, clients.ana, 'Primera');
    giveDiet(context, clients.ana, 'Segunda');
    expect(spaceOf(clients.ana).diet?.name).toBe('Segunda');
    for (let index = 0; index < 5; index += 1) giveRoutine(context, clients.ana);
    const input = { ...routineDraft(), contactId: clients.ana };
    expect(codeOf(createProgramHandler(context, input))).toBe('routine-limit');
    unwrap(archiveProgramHandler(context, { id: spaceOf(clients.ana).routines[0]?.id }));
    expect(createProgramHandler(context, input).ok).toBe(true);
  });

  it('guarda como plantilla lo asignado, con otro nombre', () => {
    const { id } = giveDiet(context, clients.ana);
    expect(codeOf(saveProgramAsTemplateHandler(context, { id, name: ' ' }))).toBe('text-empty');
    unwrap(saveProgramAsTemplateHandler(context, { id, name: 'Dieta base' }));
    expect(unwrap(listProgramsHandler(context, { kind: 'diet' }))).toMatchObject([
      { name: 'Dieta base', contactId: null },
    ]);
  });

  it('un contacto que no existe no recibe nada', () => {
    const { id } = unwrap(createProgramHandler(context, dietDraft()));
    expect(codeOf(assignProgramHandler(context, { id, contactId: 99 }))).toBe('contact-not-found');
    expect(codeOf(assignProgramHandler(context, { id }))).toBe('id-invalid');
    expect(programCount()).toBe(1);
  });
});

describe('con el acceso apagado', () => {
  it.each([
    ['sin la variable', { isPackaged: false, env: {} }],
    ['instalada', { isPackaged: true, env: { COACHDESK_ACCESO_CLIENTES: '1' } }],
  ])('app %s: las plantillas funcionan y lo asociado a una persona se rechaza', (_name, signal) => {
    const assigned = giveRoutine(context, clients.ana);
    const off = createPlatformContext(db, signal);
    const template = unwrap(createProgramHandler(off, routineDraft()));
    unwrap(updateProgramHandler(off, { ...routineDraft('Editada'), id: template.id }));
    unwrap(saveProgramAsTemplateHandler(off, { id: template.id, name: 'Copia' }));
    expect(unwrap(listProgramsHandler(off, { kind: 'routine' }))).toHaveLength(2);
    const refused = [
      assignProgramHandler(off, { id: template.id, contactId: clients.ana }),
      createProgramHandler(off, { ...routineDraft(), contactId: clients.ana }),
      updateProgramHandler(off, { ...routineDraft(), id: assigned.id }),
      archiveProgramHandler(off, { id: assigned.id }),
      saveProgramAsTemplateHandler(off, { id: assigned.id, name: 'Copia' }),
    ];
    expect(refused.map(codeOf)).toEqual(refused.map(() => 'client-access-disabled'));
    expect(programCount()).toBe(3);
  });
});
