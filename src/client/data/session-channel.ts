import type { SessionChannel } from './client-store';

const CHANNEL_NAME = 'coachdesk-cliente';

export function openSessionChannel(): SessionChannel {
  const channel = new BroadcastChannel(CHANNEL_NAME);
  return {
    notify: () => channel.postMessage('changed'),
    onChange: (listener) => channel.addEventListener('message', listener),
  };
}
