import { APP_NAME } from '../../shared/app-config';
import { Icon, type IconName } from '../ui/Icon';
import styles from './Navigation.module.css';
import { type Route, routeHref, type Section } from './route';

const ITEMS: readonly { section: Section; label: string; icon: IconName }[] = [
  { section: 'hoy', label: 'Hoy', icon: 'house' },
  { section: 'rutinas', label: 'Rutinas', icon: 'dumbbell' },
  { section: 'dieta', label: 'Dieta', icon: 'utensils' },
  { section: 'cuerpo', label: 'Cuerpo', icon: 'person-standing' },
  { section: 'cuenta', label: 'Cuenta', icon: 'circle-user-round' },
];

export function Navigation({ current }: { current: Route['section'] }) {
  return (
    <nav className={styles.navigation} aria-label="Secciones">
      <p className={styles.brand}>{APP_NAME}</p>
      <ul className={styles.items}>
        {ITEMS.map(({ section, label, icon }) => (
          <li key={section}>
            <a
              href={routeHref(section)}
              className={styles.item}
              aria-current={section === current ? 'page' : undefined}
            >
              <Icon name={icon} size={22} />
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
