import { lucideIcons } from '../../renderer/src/assets/icons/lucide-icons';
import { clientIcons } from '../assets/icons/client-icons';

const icons = { ...lucideIcons, ...clientIcons };

export type IconName = keyof typeof icons;

const SOLID_ICONS: ReadonlySet<IconName> = new Set<IconName>(['play']);

interface IconProps {
  name: IconName;
  size?: number;
  className?: string | undefined;
}

export function Icon({ name, size = 20, className }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={SOLID_ICONS.has(name) ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden="true"
      className={className}
    >
      {icons[name]}
    </svg>
  );
}
