import type { Contact } from './contact';
import type { ChargeStatus, PlannedCharge } from './rules/billing';
import type { IsoDate } from './rules/date';
import type { Currency, Money } from './rules/money';

export interface Membership {
  id: number;
  contact_id: number;
  plan_id: number;
  start_on: string;
  day_of_month: number;
  price_cents: number;
  currency: Currency;
  created_on: string;
  closed_on: string | null;
}

export interface Charge {
  id: number;
  membership_id: number;
  period: string;
  due_on: string;
  amount_cents: number;
  currency: Currency;
  created_on: string;
  paid_on: string | null;
  voided_on: string | null;
}

export interface ConversionPreview {
  price: Money;
  charges: PlannedCharge[];
  chargeCount: number;
}

export interface Conversion {
  contact: Contact;
  membership: Membership;
  charges: Charge[];
}

export interface ContactCharge extends Charge {
  status: ChargeStatus;
}

export interface ContactMembership extends Membership {
  plan_name: string;
  charges: ContactCharge[];
}

export interface ContactMemberships {
  today: IsoDate;
  memberships: ContactMembership[];
}

export interface ClosingDebt {
  chargeCount: number;
  total: Money;
}

export interface ClosingPreview {
  closedOn: IsoDate;
  generatedCharges: PlannedCharge[];
  posteriorCharges: ContactCharge[];
  debt: ClosingDebt;
  asksFormerClient: boolean;
}

export interface MembershipClosing {
  membership: Membership;
  generatedCharges: Charge[];
  voidedCharges: ContactCharge[];
  contact: Contact;
}

export interface DayChangePreview {
  currentDay: number;
  newDay: number;
  nextDueDate: IsoDate;
  createdCharges: PlannedCharge[];
  chargeCount: number;
  warning: string | null;
}

export interface DayChange {
  membership: Membership;
  generatedCharges: Charge[];
  warning: string | null;
}
