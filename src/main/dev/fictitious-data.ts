import { rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import type { Charge } from '../../shared/membership';
import type { ClientAccessSignal } from '../../shared/platform/feature';
import type { Result } from '../../shared/result';
import type { ContactStage } from '../../shared/rules/contact';
import {
  addDays,
  dateParts,
  daysInMonth,
  type IsoDate,
  makeDate,
  parseIsoDate,
} from '../../shared/rules/date';
import { generateMissingCharges } from '../charge-generation/generate';
import { payChargeHandler, voidChargeHandler, voidPaymentHandler } from '../charges/handlers';
import { localToday } from '../clock';
import { changeContactStageHandler, createContactHandler } from '../contacts/handlers';
import { type AppDatabase, openDatabase } from '../db/open';
import { setNextFollowUpHandler } from '../follow-ups/handlers';
import { closeMembershipHandler, previewCloseHandler } from '../memberships/closing';
import { convertToClientHandler, previewConversionHandler } from '../memberships/handlers';
import { createPlanHandler, deactivatePlanHandler } from '../plans/handlers';
import { loadFictitiousPlatform } from './fictitious-platform';

export const FICTITIOUS_DATA_SIGNAL = 'COACHDESK_DATOS_FICTICIOS';
export const FICTITIOUS_DATA_SIGNAL_VALUE = '1';
export const FICTITIOUS_DATABASE_FILE = 'datos-ficticios.db';
const DAY_31_MEMBERSHIP_START = '2026-01-31';
const MONTHS_WITHOUT_OPENING = 3;
const TEMPLATES_ONLY: ClientAccessSignal = { isPackaged: false, env: {} };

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

const loadFailure = (piece: string, codes: string) =>
  new FictitiousDataError(
    `No se cargaron los datos ficticios: falló «${piece}» (${codes}). No quedó nada del conjunto.`,
  );

function required<T>(piece: string, result: Result<T>): T {
  if (result.ok) return result.value;
  throw loadFailure(piece, result.errors.map((error) => error.code).join(', '));
}

type ChargeHistory = 'paid' | 'paid-on-opening-day' | 'payment-voided' | 'voided';

interface FictitiousMembership {
  planName: string;
  startOn: IsoDate | { monthsBeforeLoad: number };
  chargeHistory?: readonly ChargeHistory[];
  closing?: { becomeFormerClient: boolean };
}

interface FictitiousContact {
  name: string;
  phone?: string;
  stages: ContactStage[];
  createdOnOpeningDay?: boolean;
  followUp?: { daysFromToday: number; note: string };
  membership?: FictitiousMembership;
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
    membership: {
      planName: 'Mensual',
      startOn: DAY_31_MEMBERSHIP_START as IsoDate,
      chargeHistory: ['paid-on-opening-day'],
    },
  },
  {
    name: 'Hugo Ficticio Araya',
    phone: '1000 0008',
    stages: [],
    membership: { planName: 'Pareja', startOn: { monthsBeforeLoad: 0 } },
  },
  {
    name: 'Irene Ficticia Salas',
    phone: '1000 0009',
    stages: [],
    membership: {
      planName: 'Mensual',
      startOn: { monthsBeforeLoad: 2 },
      chargeHistory: ['paid'],
      closing: { becomeFormerClient: false },
    },
  },
  {
    name: 'Javier Ficticio Quesada',
    phone: '1000 0010',
    stages: [],
    membership: {
      planName: 'Pareja',
      startOn: { monthsBeforeLoad: 1 },
      chargeHistory: ['paid', 'voided'],
      closing: { becomeFormerClient: true },
    },
  },
  {
    name: 'Karla Ficticia Brenes',
    stages: [],
    membership: {
      planName: 'Mensual',
      startOn: { monthsBeforeLoad: 1 },
      chargeHistory: ['payment-voided'],
    },
  },
  { name: 'Mario Ficticio León', phone: '1000 0012', stages: [], createdOnOpeningDay: true },
];

function monthsBefore(date: IsoDate, months: number): IsoDate {
  const { year, month, day } = dateParts(date);
  const monthIndex = year * 12 + month - 1 - months;
  const targetYear = Math.floor(monthIndex / 12);
  const targetMonth = (monthIndex % 12) + 1;
  return makeDate(targetYear, targetMonth, Math.min(day, daysInMonth(targetYear, targetMonth)));
}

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

interface LoadDates {
  todayDate: IsoDate;
  loadDate: IsoDate;
}

type PieceName = (action: string) => string;

function recordChargeHistory(
  db: AppDatabase,
  charge: Charge,
  history: ChargeHistory,
  piece: PieceName,
  { todayDate, loadDate }: LoadDates,
): void {
  const paidOnOpeningDay = history === 'paid-on-opening-day';
  const recordedOn = paidOnOpeningDay ? todayDate : loadDate;
  const today = () => recordedOn;
  const chargeId = charge.id;
  if (history === 'voided') {
    const reason = 'Motivo ficticio: mes de cortesía';
    required(piece('anular un cobro'), voidChargeHandler(db, { chargeId, reason }, today));
    return;
  }
  required(
    piece('registrar un pago'),
    payChargeHandler(db, { chargeId, paidOn: paidOnOpeningDay ? todayDate : charge.due_on }, today),
  );
  if (history === 'payment-voided') {
    const reason = 'Motivo ficticio: pago anotado por error';
    required(piece('anular un pago'), voidPaymentHandler(db, { chargeId, reason }, today));
  }
}

function closeFictitiousMembership(
  db: AppDatabase,
  membershipId: number,
  { becomeFormerClient }: { becomeFormerClient: boolean },
  piece: PieceName,
  loadDate: IsoDate,
): void {
  const today = () => loadDate;
  const closing = { membershipId, closedOn: loadDate };
  const preview = required(piece('calcular el cierre'), previewCloseHandler(db, closing, today));
  required(
    piece('cerrar la membresía'),
    closeMembershipHandler(
      db,
      {
        ...closing,
        voidChargeIds: [],
        expectedPosteriorChargeIds: preview.posteriorCharges.map((charge) => charge.id),
        becomeFormerClient,
      },
      today,
    ),
  );
}

function createMembership(
  db: AppDatabase,
  contactId: number,
  membership: FictitiousMembership,
  planIds: Map<string, number>,
  piece: PieceName,
  dates: LoadDates,
): void {
  const { loadDate } = dates;
  const today = () => loadDate;
  const { startOn, chargeHistory = [], closing } = membership;
  const conversion = {
    contactId,
    planId: planIds.get(membership.planName),
    startOn:
      typeof startOn === 'string' ? startOn : monthsBefore(loadDate, startOn.monthsBeforeLoad),
  };
  const preview = required(
    piece('calcular la vista previa'),
    previewConversionHandler(db, conversion, today),
  );
  const created = required(
    piece('convertir a cliente'),
    convertToClientHandler(db, { ...conversion, expectedChargeCount: preview.chargeCount }, today),
  );
  for (const [index, charge] of created.charges.entries()) {
    const history = chargeHistory[index];
    if (history) recordChargeHistory(db, charge, history, piece, dates);
  }
  if (closing) closeFictitiousMembership(db, created.membership.id, closing, piece, loadDate);
}

function createContact(
  db: AppDatabase,
  contact: FictitiousContact,
  planIds: Map<string, number>,
  dates: LoadDates,
): number {
  const { todayDate, loadDate } = dates;
  const today = () => loadDate;
  const createdOn = contact.createdOnOpeningDay ? todayDate : loadDate;
  const piece = (action: string) => `${action} de ${contact.name}`;
  const { id } = required(
    piece('crear el contacto'),
    createContactHandler(db, { name: contact.name, phone: contact.phone ?? null }, () => createdOn),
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
    createMembership(db, id, contact.membership, planIds, piece, dates);
  }
  return id;
}

function recordLastOpening(db: AppDatabase, loadDate: IsoDate): void {
  const { outcome, problem } = generateMissingCharges(db, () => loadDate);
  if (outcome !== 'generated') {
    throw loadFailure('anotar la última apertura', problem?.code ?? outcome);
  }
}

export function loadFictitiousData(
  db: AppDatabase,
  today: () => string = localToday,
  platformSignal: ClientAccessSignal | null = null,
): void {
  const todayDate = required('leer la fecha de hoy', parseIsoDate(today()));
  const loadDate = monthsBefore(todayDate, MONTHS_WITHOUT_OPENING);
  db.transaction(() => {
    const planIds = createPlans(db, () => loadDate);
    const contactIds = new Map(
      CONTACTS.map((contact) => [
        contact.name,
        createContact(db, contact, planIds, { todayDate, loadDate }),
      ]),
    );
    recordLastOpening(db, loadDate);
    if (platformSignal) {
      loadFictitiousPlatform({ db, signal: platformSignal, contactIds, loadDate, required });
    }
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
  platformSignal: ClientAccessSignal = TEMPLATES_ONLY,
): AppDatabase {
  const filePath = join(folder, FICTITIOUS_DATABASE_FILE);
  try {
    rmSync(filePath, { force: true });
  } catch (error) {
    throw fictitiousFileProblem(error);
  }
  const db = openFictitiousFile(filePath);
  try {
    loadFictitiousData(db, today, platformSignal);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
