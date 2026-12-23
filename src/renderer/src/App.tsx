import { useEffect, useState } from 'react';
import { APP_NAME } from '../../shared/app-config';
import styles from './App.module.css';
import type { IconName } from './assets/icons/lucide-icons';
import { BackupNotice } from './backup/BackupNotice';
import { BackupScreen } from './backup/BackupScreen';
import { useBackupStatus } from './backup/useBackupStatus';
import { GenerationNotice } from './charge-generation/GenerationNotice';
import { ChargesScreen } from './charges/ChargesScreen';
import { Icon } from './components/Icon';
import { Tag } from './components/Tag';
import { ContactDetail } from './contacts/ContactDetail';
import { ContactsScreen } from './contacts/ContactsScreen';
import { DashboardScreen } from './dashboard/DashboardScreen';
import { FollowUpsScreen } from './follow-ups/FollowUpsScreen';
import { PipelineScreen } from './pipeline/PipelineScreen';
import { PlansScreen } from './plans/PlansScreen';
import { ActivityScreen } from './platform/activity/ActivityScreen';
import { BodyScreen } from './platform/body/BodyScreen';
import { LeaveGuardProvider, useRequestLeave } from './platform/shared/LeaveGuard';
import { PlatformProvider, usePlatform } from './platform/shared/PlatformProvider';
import { PlatformAlerts } from './platform/status/PlatformAlerts';
import { SyncIndicator } from './platform/status/SyncIndicator';
import { TemplatesScreen } from './platform/templates/TemplatesScreen';

type Section =
  | 'dashboard'
  | 'contacts'
  | 'pipeline'
  | 'followUps'
  | 'plans'
  | 'charges'
  | 'routines'
  | 'diets'
  | 'body'
  | 'activity'
  | 'backup';

type SectionLink = { id: Section; label: string; icon: IconName; needsClientAccess?: boolean };

type SectionGroup = { id: string; label: string | null; links: readonly SectionLink[] };

const SECTION_GROUPS: readonly SectionGroup[] = [
  {
    id: 'start',
    label: null,
    links: [{ id: 'dashboard', label: 'Inicio', icon: 'layout-dashboard' }],
  },
  {
    id: 'business',
    label: 'Negocio',
    links: [
      { id: 'contacts', label: 'Contactos', icon: 'users' },
      { id: 'pipeline', label: 'Pipeline', icon: 'kanban' },
      { id: 'followUps', label: 'Seguimientos', icon: 'calendar-check' },
      { id: 'plans', label: 'Planes', icon: 'tag' },
      { id: 'charges', label: 'Cobros', icon: 'wallet' },
    ],
  },
  {
    id: 'training',
    label: 'Entrenamiento',
    links: [
      { id: 'routines', label: 'Rutinas', icon: 'dumbbell' },
      { id: 'diets', label: 'Dietas', icon: 'utensils' },
      { id: 'body', label: 'Cuerpo', icon: 'person-standing' },
      { id: 'activity', label: 'Actividad', icon: 'activity', needsClientAccess: true },
    ],
  },
  { id: 'data', label: null, links: [{ id: 'backup', label: 'Respaldo', icon: 'hard-drive' }] },
];

const WIDE_SECTIONS: readonly Section[] = ['routines', 'diets'];

export function App() {
  return (
    <PlatformProvider>
      <LeaveGuardProvider>
        <AppShell />
      </LeaveGuardProvider>
    </PlatformProvider>
  );
}

function AppShell() {
  const [isDevelopment, setIsDevelopment] = useState(false);
  const [section, setSection] = useState<Section>('dashboard');
  const [openContactId, setOpenContactId] = useState<number | null>(null);
  const [navigationCount, setNavigationCount] = useState(0);
  const backup = useBackupStatus();
  const { isClientAccessEnabled } = usePlatform();
  const requestLeave = useRequestLeave();

  useEffect(() => {
    window.api
      .getSystemStatus()
      .then((status) => setIsDevelopment(status.isDevelopment))
      .catch(() => setIsDevelopment(false));
  }, []);

  function goTo(target: Section, contactId: number | null = null) {
    requestLeave(() => {
      setSection(target);
      setOpenContactId(contactId);
      setNavigationCount((count) => count + 1);
      window.scrollTo(0, 0);
    });
  }

  const openContact = (contactId: number) => goTo('contacts', contactId);

  return (
    <div className={styles.app}>
      <aside className={styles.sidebar}>
        <div className={styles.brandBar}>
          <span className={styles.brand}>{APP_NAME}</span>
          {isDevelopment && <Tag>Modo desarrollo</Tag>}
        </div>
        <nav aria-label="Secciones" className={styles.nav}>
          {SECTION_GROUPS.map((group) => (
            <div key={group.id} className={styles.navGroup}>
              {group.label && <p className={styles.navLabel}>{group.label}</p>}
              {group.links
                .filter(({ needsClientAccess }) => !needsClientAccess || isClientAccessEnabled)
                .map(({ id, label, icon }) => (
                  <button
                    key={id}
                    type="button"
                    className={styles.navItem}
                    aria-current={section === id ? 'page' : undefined}
                    onClick={() => goTo(id)}
                  >
                    <Icon name={icon} size={18} className={styles.navIcon} />
                    {label}
                  </button>
                ))}
            </div>
          ))}
        </nav>
        <SyncIndicator />
      </aside>
      <main
        className={styles.main}
        data-wide={WIDE_SECTIONS.includes(section) || undefined}
        data-stage={section === 'body' || undefined}
      >
        <BackupNotice controller={backup} showActionMessage={section !== 'backup'} />
        <PlatformAlerts
          showsReminders={section === 'dashboard'}
          onOpenContact={openContact}
          onReview={() => goTo('activity')}
        />
        <GenerationNotice />
        {section === 'dashboard' && (
          <DashboardScreen key={navigationCount} onGoToContacts={() => goTo('contacts')} />
        )}
        {section === 'contacts' && openContactId !== null && (
          <ContactDetail
            key={navigationCount}
            id={openContactId}
            onBack={() => goTo('contacts')}
            onGoToPlans={() => goTo('plans')}
          />
        )}
        {section === 'contacts' && openContactId === null && (
          <ContactsScreen key={navigationCount} onGoToPlans={() => goTo('plans')} />
        )}
        {section === 'pipeline' && (
          <PipelineScreen
            key={navigationCount}
            onGoToContacts={() => goTo('contacts')}
            onGoToPlans={() => goTo('plans')}
          />
        )}
        {section === 'followUps' && (
          <FollowUpsScreen
            key={navigationCount}
            onGoToContacts={() => goTo('contacts')}
            onGoToPlans={() => goTo('plans')}
          />
        )}
        {section === 'plans' && <PlansScreen key={navigationCount} />}
        {section === 'charges' && (
          <ChargesScreen key={navigationCount} onGoToPlans={() => goTo('plans')} />
        )}
        {section === 'routines' && (
          <TemplatesScreen
            key={`routines-${navigationCount}`}
            kind="routine"
            onOpenContact={openContact}
          />
        )}
        {section === 'diets' && (
          <TemplatesScreen
            key={`diets-${navigationCount}`}
            kind="diet"
            onOpenContact={openContact}
          />
        )}
        {section === 'body' && <BodyScreen key={navigationCount} />}
        {section === 'activity' && isClientAccessEnabled && (
          <ActivityScreen key={navigationCount} onOpenContact={openContact} />
        )}
        {section === 'backup' && <BackupScreen key={navigationCount} controller={backup} />}
      </main>
    </div>
  );
}
