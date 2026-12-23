import { useEffect, useState } from 'react';
import { APP_NAME } from '../shared/app-config';
import styles from './App.module.css';
import { AccountScreen } from './account/AccountScreen';
import { BodyScreen } from './body/BodyScreen';
import { useOfflineBody } from './body/offline-body';
import { DietScreen } from './diet/DietScreen';
import { AlreadyInside } from './entry/AlreadyInside';
import { ConsentScreen } from './entry/ConsentScreen';
import { EntryScreen } from './entry/EntryScreen';
import { Unreachable } from './entry/Unreachable';
import { RoutinesScreen } from './routines/RoutinesScreen';
import { Announcements } from './shell/Announcements';
import { useClientState } from './shell/client-context';
import { Navigation } from './shell/Navigation';
import { type Route, replaceRoute, useRoute } from './shell/route';
import { SpaceNotices } from './shell/SpaceNotices';
import { TodayScreen } from './today/TodayScreen';
import { WorkoutScreen } from './workout/WorkoutScreen';

const SECTION_TITLES: Record<Route['section'], string> = {
  hoy: 'Hoy',
  rutinas: 'Rutinas',
  dieta: 'Dieta',
  cuerpo: 'Cuerpo',
  cuenta: 'Cuenta',
  entrenar: 'Entrenamiento',
};

function CurrentSection({ route }: { route: Route }) {
  switch (route.section) {
    case 'rutinas':
      return <RoutinesScreen dayId={route.detail} />;
    case 'dieta':
      return <DietScreen />;
    case 'cuerpo':
      return <BodyScreen muscleId={route.detail} />;
    case 'cuenta':
      return <AccountScreen />;
    default:
      return <TodayScreen />;
  }
}

function Inside() {
  const route = useRoute();
  const { workout } = useClientState();
  const isTraining = route.section === 'entrenar';
  useOfflineBody(isTraining);
  const place = `${route.section}/${route.detail ?? ''}`;

  useEffect(() => {
    document.title = `${SECTION_TITLES[route.section]} · ${APP_NAME}`;
  }, [route.section]);

  useEffect(() => {
    if (place) window.scrollTo(0, 0);
  }, [place]);

  useEffect(() => {
    if (isTraining && !workout) replaceRoute('hoy');
  }, [isTraining, workout]);

  if (isTraining && workout) return <WorkoutScreen session={workout} />;
  return (
    <div className={styles.shell}>
      <Navigation current={route.section} />
      <main className={styles.main}>
        <SpaceNotices />
        <CurrentSection route={route} />
      </main>
    </div>
  );
}

function Starting() {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), 600);
    return () => clearTimeout(timer);
  }, []);
  return (
    <main className={styles.starting} aria-busy="true">
      <p role="status">{isSlow ? 'Abriendo tu espacio…' : ''}</p>
    </main>
  );
}

function CurrentPhase({ invitation }: { invitation: string | null }) {
  const { phase } = useClientState();
  const [pendingInvitation, setPendingInvitation] = useState(invitation);
  const hasEntered = phase === 'ready' || phase === 'consent';

  if (pendingInvitation !== null && hasEntered) {
    return <AlreadyInside code={pendingInvitation} onResolved={() => setPendingInvitation(null)} />;
  }
  switch (phase) {
    case 'starting':
      return <Starting />;
    case 'entry':
      return (
        <EntryScreen
          initialCode={pendingInvitation ?? ''}
          onEntering={() => setPendingInvitation(null)}
        />
      );
    case 'consent':
      return <ConsentScreen />;
    case 'ready':
      return <Inside />;
    case 'unreachable':
    case 'broken':
      return <Unreachable />;
  }
}

export function App({ invitation }: { invitation: string | null }) {
  return (
    <>
      <CurrentPhase invitation={invitation} />
      <Announcements />
    </>
  );
}
