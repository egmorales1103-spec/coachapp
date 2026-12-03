import { useCallback, useEffect, useRef, useState } from 'react';
import { LIST_UNEXPECTED_MESSAGE } from '../contacts/contacts-view';
import { LoadRequests } from './load-requests';
import type { ContactsLoad, FollowUpsLoad } from './load-states';
import { FOLLOW_UPS_UNEXPECTED_MESSAGE, loadFailureMessage } from './next-follow-up-view';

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

async function fetchFollowUps(unexpectedMessage: string): Promise<FollowUpsLoad> {
  try {
    const result = await window.api.listPendingFollowUps();
    return result.ok
      ? { status: 'loaded', pending: result.value }
      : { status: 'failed', message: loadFailureMessage(result.errors, unexpectedMessage) };
  } catch {
    return { status: 'failed', message: unexpectedMessage };
  }
}

export function useContactsWithFollowUps(
  followUpsUnexpectedMessage: string = FOLLOW_UPS_UNEXPECTED_MESSAGE,
) {
  const [contactsLoad, setContactsLoad] = useState<ContactsLoad>({ status: 'loading' });
  const [followUpsLoad, setFollowUpsLoad] = useState<FollowUpsLoad>({ status: 'loading' });
  const [appliedLoadCount, setAppliedLoadCount] = useState(0);
  const requests = useRef(new LoadRequests());

  const reloadAll = useCallback(async () => {
    const ticket = requests.current.startAll();
    const [contacts, followUps] = await Promise.all([
      fetchContacts(),
      fetchFollowUps(followUpsUnexpectedMessage),
    ]);
    if (!requests.current.isLatestAll(ticket)) return;
    setContactsLoad(contacts);
    if (requests.current.isLatestFollowUps(ticket)) setFollowUpsLoad(followUps);
    setAppliedLoadCount((count) => count + 1);
  }, [followUpsUnexpectedMessage]);

  const reloadFollowUps = useCallback(async () => {
    const ticket = requests.current.startFollowUps();
    const followUps = await fetchFollowUps(followUpsUnexpectedMessage);
    if (requests.current.isLatestFollowUps(ticket)) setFollowUpsLoad(followUps);
  }, [followUpsUnexpectedMessage]);

  useEffect(() => {
    void reloadAll();
  }, [reloadAll]);

  return { contactsLoad, followUpsLoad, appliedLoadCount, reloadAll, reloadFollowUps };
}
