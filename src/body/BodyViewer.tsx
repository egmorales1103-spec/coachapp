import { useCallback, useEffect, useRef, useState } from 'react';
import { MUSCLES, type MuscleId } from '../shared/platform/muscles';
import { bodyManifest } from './assets';
import { BodyMap } from './BodyMap';
import { Credits } from './Credits';
import type { BodyView } from './engine';
import type { BodyLayer } from './logic/layers';
import { type FacingSide, muscleName } from './logic/muscle-views';
import { OrbitSlider } from './OrbitSlider';
import { Segmented } from './Segmented';
import { StageNotice } from './StageNotice';
import { useStage } from './use-stage';
import { runViewKey } from './view-keys';
import styles from './viewer.module.css';

export interface BodyViewerProps {
  selectedMuscle: MuscleId | null;
  onSelectMuscle: (muscle: MuscleId | null) => void;
}

const SIDES: readonly { value: FacingSide; label: string }[] = [
  { value: 'front', label: 'Frente' },
  { value: 'back', label: 'Espalda' },
];
const LAYERS: readonly { value: BodyLayer; label: string }[] = [
  { value: 'surface', label: 'Superficial' },
  { value: 'deep', label: 'Profunda' },
];
const STAGE_LABEL =
  'Cuerpo en 3D. Girá con las flechas, acercá con más y menos, y volvé con Escape.';

function BodyStage3D({
  selectedMuscle,
  onSelectMuscle,
  onFail,
}: BodyViewerProps & { onFail: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const lineRef = useRef<HTMLSpanElement>(null);
  const nameRef = useRef<HTMLSpanElement>(null);
  const hoverRef = useRef<HTMLSpanElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const propsRef = useRef({ selectedMuscle, onSelectMuscle });
  const [side, setSide] = useState<FacingSide>('front');
  const [layer, setLayer] = useState<BodyLayer>('surface');
  const [isOverview, setIsOverview] = useState(true);

  const { status, viewRef } = useStage<BodyView>(hostRef, async (engine, request) => {
    const labels = {
      dot: dotRef.current,
      line: lineRef.current,
      name: nameRef.current,
      hover: hoverRef.current,
    };
    const { dot, line, name, hover } = labels;
    if (!dot || !line || !name || !hover) throw new Error('Faltan las etiquetas del visor');
    const mounted = await engine.mountBody({
      ...request,
      labels: { dot, line, name, hover },
      keyboard: sliderRef.current,
      events: {
        onPick: (muscle) => propsRef.current.onSelectMuscle(muscle),
        onFacing: setSide,
        onLayer: setLayer,
        onFramingChange: setIsOverview,
      },
    });
    mounted?.view.select(propsRef.current.selectedMuscle);
    return mounted;
  });

  useEffect(() => {
    propsRef.current = { selectedMuscle, onSelectMuscle };
    viewRef.current?.select(selectedMuscle);
  }, [selectedMuscle, onSelectMuscle, viewRef]);

  const hasFailed = status.name === 'failed';
  useEffect(() => {
    if (hasFailed) onFail();
  }, [hasFailed, onFail]);

  function leave(): boolean {
    if (!selectedMuscle && isOverview) return false;
    viewRef.current?.resetView();
    if (selectedMuscle) onSelectMuscle(null);
    return true;
  }

  function face(next: FacingSide) {
    viewRef.current?.face(next);
    if (selectedMuscle) onSelectMuscle(null);
  }

  const isReady = status.name === 'ready';
  return (
    <div className={styles.viewer} data-ready={isReady}>
      {!isReady && (
        <div className={styles.placeholder} aria-hidden="true">
          <BodyMap side="front" selected={selectedMuscle} />
        </div>
      )}
      <div ref={hostRef} className={styles.canvasHost} />
      <OrbitSlider
        ref={sliderRef}
        label={STAGE_LABEL}
        facing={side === 'front' ? 'De frente' : 'De espalda'}
        onTurnTo={(degrees) => viewRef.current?.turnTo(degrees)}
        onKeyDown={(event) => {
          const view = viewRef.current;
          if (!view) return;
          const wasUsed = runViewKey(event, {
            turn: (horizontal, vertical) => view.turn(horizontal, vertical),
            zoom: (direction) => view.zoom(direction),
            leave,
          });
          if (!wasUsed) return;
          event.preventDefault();
          event.stopPropagation();
        }}
      />
      <div className={styles.labels} aria-hidden="true">
        <span ref={lineRef} className={styles.labelLine} />
        <span ref={dotRef} className={styles.labelDot} />
        <span ref={nameRef} className={styles.labelName} />
        <span ref={hoverRef} className={styles.labelHover} />
      </div>
      <p className={styles.hiddenText} role="status">
        {isReady && selectedMuscle ? `${muscleName(selectedMuscle)}, resaltado en el cuerpo` : ''}
      </p>
      <StageNotice status={status} label="Preparando el cuerpo…" />
      {isReady && (selectedMuscle || !isOverview) && (
        <button type="button" className={`${styles.chip} ${styles.leave}`} onClick={leave}>
          Ver todo
        </button>
      )}
      {isReady && (
        <div className={styles.controls}>
          <Credits />
          <div className={styles.sides}>
            <div className={styles.layers}>
              <Segmented
                label="Capa de músculos"
                options={LAYERS}
                value={layer}
                onChange={(next) => viewRef.current?.peel(next)}
              />
            </div>
            <Segmented label="Lado del cuerpo" options={SIDES} value={side} onChange={face} />
          </div>
          <div className={styles.zoom}>
            <button
              type="button"
              className={styles.round}
              aria-label="Alejar"
              onClick={() => viewRef.current?.zoom(-1)}
            >
              −
            </button>
            <button
              type="button"
              className={styles.round}
              aria-label="Acercar"
              onClick={() => viewRef.current?.zoom(1)}
            >
              +
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function FlatBody({
  selectedMuscle,
  onSelectMuscle,
  onRetry,
}: BodyViewerProps & { onRetry: (() => void) | null }) {
  const [focused, setFocused] = useState<MuscleId | null>(null);
  const toggle = useCallback(
    (muscle: MuscleId) => onSelectMuscle(muscle === selectedMuscle ? null : muscle),
    [onSelectMuscle, selectedMuscle],
  );
  return (
    <div className={styles.viewer} data-ready="true">
      <fieldset className={styles.flat}>
        <legend className={styles.hiddenText}>Cuerpo de frente y de espalda</legend>
        {(['front', 'back'] as const).map((side) => (
          <figure key={side} className={styles.flatFigure}>
            <BodyMap side={side} selected={selectedMuscle} focused={focused} onSelect={toggle} />
            <figcaption>{side === 'front' ? 'Frente' : 'Espalda'}</figcaption>
          </figure>
        ))}
        <div className={styles.hiddenText}>
          {MUSCLES.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === selectedMuscle}
              onFocus={() => setFocused(id)}
              onBlur={() => setFocused(null)}
              onClick={() => toggle(id)}
            >
              {name}
            </button>
          ))}
        </div>
      </fieldset>
      <div className={styles.controls}>
        <Credits />
        <p className={styles.flatName} role="status">
          {selectedMuscle ? muscleName(selectedMuscle) : 'Vista plana: el 3D no abrió'}
        </p>
        <div className={styles.zoom}>
          {onRetry && (
            <button type="button" className={styles.chip} onClick={onRetry}>
              Probar 3D
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function BodyViewer(props: BodyViewerProps) {
  const [isFlat, setIsFlat] = useState(bodyManifest === null);
  const failRef = useRef(() => setIsFlat(true));
  if (isFlat) {
    return <FlatBody {...props} onRetry={bodyManifest ? () => setIsFlat(false) : null} />;
  }
  return <BodyStage3D {...props} onFail={failRef.current} />;
}
