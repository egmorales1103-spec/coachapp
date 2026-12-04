import type { Contact } from './contact';
import type { PlannedCharge } from './rules/billing';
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
}

export interface Charge {
  id: number;
  membership_id: number;
  period: string;
  due_on: string;
  amount_cents: number;
  currency: Currency;
  created_on: string;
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
