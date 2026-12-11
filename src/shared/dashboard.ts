import type { IsoDate, Period } from './rules/date';
import type { Currency } from './rules/money';

export interface DashboardAmount {
  count: number;
  totalCents: number;
  currency: Currency;
}

export interface DashboardCount {
  count: number;
}

export interface Dashboard {
  today: IsoDate;
  month: Period;
  income: DashboardAmount;
  receivable: DashboardAmount;
  overdue: DashboardAmount;
  newLeads: DashboardCount;
  overdueFollowUps: DashboardCount;
  contactCount: number;
}
