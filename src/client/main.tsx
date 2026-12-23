import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../renderer/src/styles/tokens.css';
import '../renderer/src/styles/base.css';
import './styles/client.css';
import { App } from './App';
import { ClientApi } from './data/client-api';
import { ClientStore } from './data/client-store';
import { createExitMark } from './data/exit-mark';
import { LocalDatabase } from './data/local-database';
import { openSessionChannel } from './data/session-channel';
import { takeInvitationFromAddress } from './entry/invitation-address';
import { AppUpdate } from './shell/app-update';
import { ClientContext } from './shell/client-context';
import { InstallPrompt } from './shell/install-prompt';

const container = document.getElementById('root');
if (!container) throw new Error('Falta el contenedor de la app');

const invitation = takeInvitationFromAddress();

const store = new ClientStore({
  openDatabase: () => LocalDatabase.open(),
  api: new ClientApi(),
  channel: openSessionChannel(),
  exitMark: createExitMark(),
  isNetworkUp: () => navigator.onLine,
});
const update = new AppUpdate();
const install = new InstallPrompt();

install.listen();
window.addEventListener('online', () => void store.resumeSync());
window.addEventListener('offline', () => void store.sync());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void store.retrySaving();
  const isTraining = window.location.hash.startsWith('#/entrenar');
  if (document.visibilityState === 'visible' && !isTraining) void store.resumeSync();
});

createRoot(container).render(
  <StrictMode>
    <ClientContext value={{ store, update, install }}>
      <App invitation={invitation} />
    </ClientContext>
  </StrictMode>,
);

void store.start();
if (import.meta.env.PROD) void update.register();
