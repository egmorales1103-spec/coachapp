import { useCallback, useEffect, useRef, useState } from 'react';
import type { Contact } from '../../../shared/contact';
import type { PendingFollowUps } from '../../../shared/follow-up';
import { LIST_UNEXPECTED_MESSAGE } from '../contacts/contacts-view';
import { LoadRequests } from './load-requests';
import { FOLLOW_UPS_UNEXPECTED_MESSAGE, loadFailureMessage } from './next-follow-up-view';

export type ContactsLoad =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; contacts: Contact[] };

export type FollowUpsLoad =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; pending: PendingFollowUps };

async function fetchContacts(): Promise<ContactsLoad> {
  try {
    const result = await window.api.listContacts();
    return result.ok
      ? { status: 'loaded', contacts: result.value }
      : { status: 'failed', message: loadFailureMessage(result.errors, LIST_UNEXPECTED_MESSAGE) };
  } catch {
    return { status: 'failed', message: LIST_UNEXPECTED_MESSAGE };
  }
}

async function fetchFollowUps(): Promise<FollowUpsLoad> {
  try {
    const result = await window.api.listPendingFollowUps();
    return result.ok
      ? { status: 'loaded', pending: result.value }
      : {
          status: 'failed',
          message: loadFailureMessage(result.errors, FOLLOW_UPS_UNEXPECTED_MESSAGE),
        };
  } catch {
    return { status: 'failed', message: FOLLOW_UPS_UNEXPECTED_MESSAGE };
  }
}

export function useContactsWithFollowUps() {
  const [contactsLoad, setContactsLoad] = useState<ContactsLoad>({ status: 'loading' });
  const [followUpsLoad, setFollowUpsLoad] = useState<FollowUpsLoad>({ status: 'loading' });
  const [appliedLoadCount, setAppliedLoadCount] = useState(0);
  const requests = useRef(new LoadRequests());

  const reloadAll = useCallback(async () => {
    const ticket = requests.current.startAll();
    const [contacts, followUps] = await Promise.all([fetchContacts(), fetchFollowUps()]);
    if (!requests.current.isLatestAll(ticket)) return;
    setContactsLoad(contacts);
    if (requests.current.isLatestFollowUps(ticket)) setFollowUpsLoad(followUps);
    setAppliedLoadCount((count) => count + 1);
  }, []);

  const reloadFollowUps = useCallback(async () => {
    const ticket = requests.current.startFollowUps();
    const followUps = await fetchFollowUps();
    if (requests.current.isLatestFollowUps(ticket)) setFollowUpsLoad(followUps);
  }, []);

  useEffect(() => {
    void reloadAll();
  }, [reloadAll]);

  return { contactsLoad, followUpsLoad, appliedLoadCount, reloadAll, reloadFollowUps };
}
