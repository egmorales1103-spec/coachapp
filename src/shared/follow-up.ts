import type { IsoDate } from './rules/date';

export interface FollowUp {
  id: number;
  contact_id: number;
  due_on: IsoDate | null;
  note: string;
  done_on: IsoDate | null;
}

export interface PendingFollowUp extends FollowUp {
  overdue: boolean;
}

export interface ContactFollowUps {
  pending: PendingFollowUp | null;
  done: FollowUp[];
}

export interface PendingFollowUps {
  today: IsoDate;
  items: PendingFollowUp[];
}
