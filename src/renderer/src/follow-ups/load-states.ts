import type { Contact } from '../../../shared/contact';
import type { PendingFollowUps } from '../../../shared/follow-up';

export type ContactsLoad =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; contacts: Contact[] };

export type FollowUpsLoad =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; pending: PendingFollowUps };
