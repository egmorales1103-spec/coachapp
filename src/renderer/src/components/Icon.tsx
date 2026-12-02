import { type IconName, lucideIcons } from '../assets/icons/lucide-icons';

type IconProps = {
  name: IconName;
  size?: number;
  label?: string;
  className?: string;
};

export function Icon({ name, size = 16, label, className }: IconProps) {
  const shape = lucideIcons[name];
  const svgProps = {
    xmlns: 'http://www.w3.org/2000/svg',
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    focusable: 'false',
    className,
  } as const;

  if (label) {
    return (
      <svg {...svgProps} role="img" aria-label={label}>
        <title>{label}</title>
        {shape}
      </svg>
    );
  }

  return (
    <svg {...svgProps} aria-hidden="true">
      {shape}
    </svg>
  );
}
