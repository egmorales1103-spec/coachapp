import { rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { Result } from '../../shared/result';
import type { ContactStage } from '../../shared/rules/contact';
import { addDays, type IsoDate, parseIsoDate } from '../../shared/rules/date';
import { localToday } from '../clock';
import { changeContactStageHandler, createContactHandler } from '../contacts/handlers';
import { type AppDatabase, openDatabase } from '../db/open';
import { setNextFollowUpHandler } from '../follow-ups/handlers';
import { convertToClientHandler, previewConversionHandler } from '../memberships/handlers';
import { createPlanHandler, deactivatePlanHandler } from '../plans/handlers';

export const FICTITIOUS_DATA_SIGNAL = 'COACHDESK_DATOS_FICTICIOS';
export const FICTITIOUS_DATA_SIGNAL_VALUE = '1';
export const FICTITIOUS_DATABASE_FILE = 'datos-ficticios.db';
const DAY_31_MEMBERSHIP_START = '2026-01-31';

export class FictitiousDataError extends Error {
  override readonly name = 'FictitiousDataError';
}

export interface FictitiousDataSignal {
  isPackaged: boolean;
  env: Readonly<Record<string, string | undefined>>;
}

export function shouldLoadFictitiousData({ isPackaged, env }: FictitiousDataSignal): boolean {
  return !isPackaged && env[FICTITIOUS_DATA_SIGNAL] === FICTITIOUS_DATA_SIGNAL_VALUE;
}

function required<T>(piece: string, result: Result<T>): T {
  if (result.ok) return result.value;
  const codes = result.errors.map((error) => error.code).join(', ');
  throw new FictitiousDataError(
    `No se cargaron los datos ficticios: falló «${piece}» (${codes}). No quedó nada del conjunto.`,
  );
}

interface FictitiousContact {
  name: string;
  phone?: string;
  stages: ContactStage[];
  followUp?: { daysFromToday: number; note: string };
  membership?: { planName: string; startOn: 'today' | IsoDate };
}

const PLANS = [
  { name: 'Mensual', amountCents: 2_500_000, active: true },
  { name: 'Pareja', amountCents: 4_000_000, active: true },
  { name: 'Promo 2025', amountCents: 1_800_000, active: false },
] as const;

const CONTACTS: readonly FictitiousContact[] = [
  { name: 'Lucía Ficticia Mora', stages: [] },
  {
    name: 'Andrés Ficticio Solís',
    phone: '1000 0002',
    stages: ['contactado'],
    followUp: { daysFromToday: -3, note: 'Enviar los precios por WhatsApp' },
  },
  {
    name: 'Carmen Ficticia Rojas',
    phone: '1000 0003',
    stages: ['negociando'],
    followUp: { daysFromToday: 0, note: 'Confirmar el horario de entrenamiento' },
  },
  {
    name: 'Diego Ficticio Vargas',
    phone: '1000 0004',
    stages: [],
    followUp: { daysFromToday: 5, note: 'Escribir para presentarse' },
  },
  { name: 'Elena Ficticia Castro', phone: '1000 0005', stages: ['perdido'] },
  { name: 'Felipe Ficticio Jiménez', phone: '1000 0006', stages: ['perdido', 'contactado'] },
  {
    name: 'Gabriela Ficticia Núñez',
    phone: '1000 0007',
    stages: [],
    membership: { planName: 'Mensual', startOn: DAY_31_MEMBERSHIP_START as IsoDate },
  },
  {
    name: 'Hugo Ficticio Araya',
    phone: '1000 0008',
    stages: [],
    membership: { planName: 'Pareja', startOn: 'today' },
  },
];

function createPlans(db: AppDatabase, today: () => string): Map<string, number> {
  const planIds = new Map<string, number>();
  for (const plan of PLANS) {
    const created = required(
      `crear el plan ${plan.name}`,
      createPlanHandler(
        db,
        { name: plan.name, amountCents: plan.amountCents, currency: 'CRC' },
        today,
      ),
    );
    if (!plan.active) {
      required(
        `desactivar el plan ${plan.name}`,
        deactivatePlanHandler(db, { id: created.id }, today),
      );
    }
    planIds.set(plan.name, created.id);
  }
  return planIds;
}

function createContact(
  db: AppDatabase,
  contact: FictitiousContact,
  planIds: Map<string, number>,
  todayDate: IsoDate,
): void {
  const today = () => todayDate;
  const piece = (action: string) => `${action} de ${contact.name}`;
  const { id } = required(
    piece('crear el contacto'),
    createContactHandler(db, { name: contact.name, phone: contact.phone ?? null }, today),
  );
  for (const stage of contact.stages) {
    required(piece(`pasar a ${stage}`), changeContactStageHandler(db, { id, stage }, today));
  }
  if (contact.followUp) {
    const dueOn = addDays(todayDate, contact.followUp.daysFromToday);
    required(
      piece('agendar el seguimiento'),
      setNextFollowUpHandler(db, { contactId: id, dueOn, note: contact.followUp.note }, today),
    );
  }
  if (contact.membership) {
    const conversion = {
      contactId: id,
      planId: planIds.get(contact.membership.planName),
      startOn: contact.membership.startOn === 'today' ? todayDate : contact.membership.startOn,
    };
    const preview = required(
      piece('calcular la vista previa'),
      previewConversionHandler(db, conversion, today),
    );
    required(
      piece('convertir a cliente'),
      convertToClientHandler(
        db,
        { ...conversion, expectedChargeCount: preview.chargeCount },
        today,
      ),
    );
  }
}

export function loadFictitiousData(db: AppDatabase, today: () => string = localToday): void {
  const todayDate = required('leer la fecha de hoy', parseIsoDate(today()));
  const fixedToday = () => todayDate;
  db.transaction(() => {
    const planIds = createPlans(db, fixedToday);
    for (const contact of CONTACTS) createContact(db, contact, planIds, todayDate);
  }).immediate();
}

const fictitiousFileProblem = (cause: unknown) =>
  new FictitiousDataError(
    `No se pudo recrear ${FICTITIOUS_DATABASE_FILE}: el archivo está abierto en otro programa o la carpeta no deja escribir. No se tocó datos.db.`,
    { cause },
  );

const isCantOpen = (error: unknown): boolean =>
  error instanceof Database.SqliteError && error.code.startsWith('SQLITE_CANTOPEN');

function openFictitiousFile(filePath: string): AppDatabase {
  try {
    return openDatabase(filePath);
  } catch (error) {
    if (isCantOpen(error)) throw fictitiousFileProblem(error);
    throw error;
  }
}

export function openFictitiousDatabase(
  folder: string,
  today: () => string = localToday,
): AppDatabase {
  const filePath = join(folder, FICTITIOUS_DATABASE_FILE);
  try {
    rmSync(filePath, { force: true });
  } catch (error) {
    throw fictitiousFileProblem(error);
  }
  const db = openFictitiousFile(filePath);
  try {
    loadFictitiousData(db, today);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
