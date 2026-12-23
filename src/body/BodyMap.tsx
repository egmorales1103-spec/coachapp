import { useEffect, useId, useRef } from 'react';
import { findMuscle, type MuscleId } from '../shared/platform/muscles';
import styles from './BodyMap.module.css';
import { BODY_MAP } from './body-map-data';
import type { FacingSide } from './logic/muscle-views';

interface BodyMapProps {
  side: FacingSide;
  selected?: MuscleId | null;
  focused?: MuscleId | null;
  primary?: readonly MuscleId[];
  secondary?: readonly MuscleId[];
  onSelect?: (muscle: MuscleId) => void;
}

export function BodyMap({
  side,
  selected = null,
  focused = null,
  primary = [],
  secondary = [],
  onSelect,
}: BodyMapProps) {
  const mapRef = useRef<SVGSVGElement>(null);
  const stripesId = useId();
  const { width, height, shapes, deep } = BODY_MAP[side];

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !onSelect) return;
    const pick = ({ target }: MouseEvent) => {
      const muscle =
        target instanceof SVGPathElement ? findMuscle(target.dataset.muscle ?? '') : null;
      if (muscle) onSelect(muscle.id);
    };
    map.addEventListener('click', pick);
    return () => map.removeEventListener('click', pick);
  }, [onSelect]);

  const roleOf = (id: MuscleId): string => {
    if (id === selected || primary.includes(id)) return 'primary';
    return secondary.includes(id) ? 'secondary' : 'resting';
  };
  const fillOf = (role: string) => (role === 'secondary' ? `url(#${stripesId})` : undefined);
  return (
    <svg
      ref={mapRef}
      className={styles.map}
      viewBox={`0 0 ${width} ${height}`}
      data-touchable={onSelect !== undefined}
      aria-hidden="true"
    >
      <defs>
        <pattern
          id={stripesId}
          width="9"
          height="9"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-25)"
        >
          <rect width="9" height="9" className={styles.stripeGap} />
          <rect width="9" height="4" className={styles.stripe} />
        </pattern>
      </defs>
      {shapes.map(({ id, path }) => {
        const muscle = findMuscle(id);
        if (!muscle) return <path key={id} d={path} className={styles.passive} data-part={id} />;
        return (
          <path
            key={id}
            d={path}
            className={styles.muscle}
            data-muscle={id}
            data-role={roleOf(muscle.id)}
            fill={fillOf(roleOf(muscle.id))}
            data-focused={id === focused}
          />
        );
      })}
      {deep.map(({ id, path }) => {
        const muscle = findMuscle(id);
        const role = muscle ? roleOf(muscle.id) : 'resting';
        return role === 'resting' ? null : (
          <path
            key={`${id}-deep`}
            d={path}
            className={styles.muscle}
            data-muscle={id}
            data-role={role}
            fill={fillOf(role)}
          />
        );
      })}
    </svg>
  );
}
