import { useRef, useState } from 'react';
import { findExercise } from '../shared/platform/exercises';
import { bodyManifest } from './assets';
import { BodyMap } from './BodyMap';
import { Credits } from './Credits';
import type { CameraSide, ExerciseView } from './engine';
import type { ExerciseView as Side } from './logic/manifest';
import { muscleName } from './logic/muscle-views';
import { nextKeyPose, SPEEDS, type Speed, speedLabel } from './logic/playback';
import { OrbitSlider } from './OrbitSlider';
import { Segmented } from './Segmented';
import { StageNotice } from './StageNotice';
import { prefersCalm, useStage } from './use-stage';
import { runViewKey } from './view-keys';
import styles from './viewer.module.css';

const VIEWS: readonly { value: Side; label: string }[] = [
  { value: 'front', label: 'Frente' },
  { value: 'side', label: 'Lado' },
  { value: 'back', label: 'Atrás' },
];
const SPEED_OPTIONS = SPEEDS.map((value) => ({ value, label: speedLabel(value) }));
const FACING_NAMES: Readonly<Record<CameraSide, string>> = {
  front: 'De frente',
  side: 'De lado',
  back: 'De atrás',
  free: 'Vista libre',
};
const TIME_STEP = 0.01;

const listNames = (muscles: readonly Parameters<typeof muscleName>[0][]): string =>
  muscles.map(muscleName).join(', ');

function PlayIcon({ isPlaying }: { isPlaying: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      {isPlaying ? (
        <path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" />
      ) : (
        <path d="M8 4.8v14.4c0 .5.6.8 1 .5l10.6-7.1a.7.7 0 0 0 0-1.2L9 4.3c-.4-.3-1 0-1 .5z" />
      )}
    </svg>
  );
}

function Legend({ exerciseId }: { exerciseId: string }) {
  const exercise = findExercise(exerciseId);
  if (!exercise) return null;
  return (
    <dl className={styles.legend}>
      <div>
        <dt>
          <span className={styles.primaryMark} aria-hidden="true" />
          Principales
        </dt>
        <dd>{listNames(exercise.primary)}</dd>
      </div>
      <div>
        <dt>
          <span className={styles.secondaryMark} aria-hidden="true" />
          Ayudan
        </dt>
        <dd>{listNames(exercise.secondary)}</dd>
      </div>
    </dl>
  );
}

function FlatExercise({ exerciseId, onRetry }: { exerciseId: string; onRetry: () => void }) {
  const exercise = findExercise(exerciseId);
  if (!exercise) return null;
  return (
    <div className={styles.player}>
      <div className={styles.playerStage}>
        <div className={styles.flat}>
          {(['front', 'back'] as const).map((side) => (
            <figure key={side} className={styles.flatFigure}>
              <BodyMap side={side} primary={exercise.primary} secondary={exercise.secondary} />
              <figcaption>{side === 'front' ? 'Frente' : 'Espalda'}</figcaption>
            </figure>
          ))}
        </div>
        <Credits />
      </div>
      <div className={styles.flatNote}>
        <p>La animación no abrió. Estos son los músculos que trabaja.</p>
        <button type="button" className={styles.chip} onClick={onRetry}>
          Probar de nuevo
        </button>
      </div>
      <Legend exerciseId={exerciseId} />
    </div>
  );
}

function ExercisePlayer({ exerciseId }: { exerciseId: string }) {
  const asset = bodyManifest?.exercises.get(exerciseId);
  const duration = asset?.duration ?? 1;
  const hostRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const [isPlaying, setIsPlaying] = useState(() => !prefersCalm());
  const [speed, setSpeed] = useState<Speed>(1);
  const [side, setSide] = useState<CameraSide>('free');
  const exerciseName = findExercise(exerciseId)?.name ?? '';

  const showTime = (time: number) => {
    const input = timeRef.current;
    if (!input) return;
    input.value = String(time);
    input.style.setProperty('--avance', `${((time / duration) * 100).toFixed(2)}%`);
    input.setAttribute('aria-valuetext', `${Math.round((time / duration) * 100)} % del movimiento`);
  };

  const playbackRef = useRef({ isPlaying, speed });
  playbackRef.current = { isPlaying, speed };
  const { status, viewRef, retry } = useStage<ExerciseView>(hostRef, async (engine, request) => {
    const mounted = await engine.mountExercise({
      ...request,
      exerciseId,
      keyboard: sliderRef.current,
      events: { onTime: showTime, onSide: setSide },
    });
    mounted?.view.setSpeed(playbackRef.current.speed);
    mounted?.view.setPlaying(playbackRef.current.isPlaying);
    return mounted;
  });

  if (status.name === 'failed') {
    return <FlatExercise exerciseId={exerciseId} onRetry={retry} />;
  }

  function play(next: boolean) {
    setIsPlaying(next);
    viewRef.current?.setPlaying(next);
  }

  function seek(time: number) {
    play(false);
    viewRef.current?.seek(time);
    showTime(time);
  }

  function step(direction: 1 | -1) {
    const time = Number(timeRef.current?.value ?? 0);
    seek(nextKeyPose(time, asset?.keyPoses ?? [0], direction));
  }

  const isReady = status.name === 'ready';
  return (
    <div className={styles.player}>
      <div className={styles.playerStage} data-ready={isReady}>
        <div ref={hostRef} className={styles.canvasHost} />
        <OrbitSlider
          ref={sliderRef}
          label={`${exerciseName} en 3D. Girá con las flechas y acercá con más y menos.`}
          facing={FACING_NAMES[side]}
          onTurnTo={(degrees) => viewRef.current?.turnTo(degrees)}
          onKeyDown={(event) => {
            const view = viewRef.current;
            if (!view) return;
            const wasUsed = runViewKey(event, {
              turn: (horizontal, vertical) => view.turn(horizontal, vertical),
              zoom: (direction) => view.zoom(direction),
              leave: () => false,
            });
            if (wasUsed) event.preventDefault();
          }}
        />
        <StageNotice status={status} label="Preparando el movimiento…" />
        {isReady && (
          <div className={styles.playerTop}>
            <Segmented
              label="Vista"
              options={VIEWS}
              value={side === 'free' ? null : side}
              onChange={(next) => viewRef.current?.look(next)}
            />
          </div>
        )}
        {isReady && <Credits />}
      </div>
      <div className={styles.transport} inert={!isReady}>
        <button
          type="button"
          className={styles.round}
          aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
          onClick={() => play(!isPlaying)}
        >
          <PlayIcon isPlaying={isPlaying} />
        </button>
        <input
          ref={timeRef}
          className={styles.timeline}
          type="range"
          min={0}
          max={duration}
          step={TIME_STEP}
          defaultValue={0}
          aria-label="Avance del movimiento"
          onChange={(event) => seek(Number(event.currentTarget.value))}
        />
        {!isPlaying && (
          <div className={styles.poses}>
            <button
              type="button"
              className={styles.round}
              aria-label="Posición anterior"
              onClick={() => step(-1)}
            >
              ‹
            </button>
            <button
              type="button"
              className={styles.round}
              aria-label="Posición siguiente"
              onClick={() => step(1)}
            >
              ›
            </button>
          </div>
        )}
        <Segmented
          label="Velocidad"
          options={SPEED_OPTIONS}
          value={speed}
          onChange={(next) => {
            setSpeed(next);
            viewRef.current?.setSpeed(next);
          }}
        />
      </div>
      <Legend exerciseId={exerciseId} />
    </div>
  );
}

export function ExerciseViewer({ exerciseId }: { exerciseId: string }) {
  return <ExercisePlayer key={exerciseId} exerciseId={exerciseId} />;
}
