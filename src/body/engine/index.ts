import { findExercise } from '../../shared/platform/exercises';
import { bodyManifest } from '../assets';
import type { DetailLevel } from '../logic/manifest';
import type { ProgressListener } from './asset-library';
import { BodyView, type BodyViewEvents } from './body-view';
import { ExerciseView, type ExerciseViewEvents } from './exercise-view';
import type { LabelElements } from './muscle-label';
import { type RenderStage, type StageSlotEvents, sharedStage } from './render-stage';

export type { BodyView, BodyViewEvents } from './body-view';
export type { CameraSide, ExerciseView, ExerciseViewEvents } from './exercise-view';
export { activeStage } from './render-stage';

export interface Mounted<View> {
  view: View;
  close: () => void;
}

interface MountOptions<Events> {
  host: HTMLElement;
  keyboard: HTMLElement | null;
  isCalm: boolean;
  onProgress: ProgressListener;
  stageEvents: StageSlotEvents;
  events: Events;
  signal: AbortSignal;
}

async function loadBody(stage: RenderStage, onProgress: ProgressListener) {
  const level: DetailLevel = stage.quality.detail;
  return (await stage.library.loadBody(level, onProgress)).scene;
}

export async function mountBody(
  options: MountOptions<BodyViewEvents> & { labels: LabelElements },
): Promise<Mounted<BodyView> | null> {
  const { host, keyboard, isCalm, labels, events, signal } = options;
  const stage = sharedStage();
  const slot = stage.open(host, options.stageEvents);
  try {
    const source = await loadBody(stage, options.onProgress);
    if (signal.aborted) {
      slot.release();
      return null;
    }
    const view = new BodyView({
      slot,
      host,
      keyboard,
      labels,
      isCalm,
      shadowSize: stage.quality.shadowSize,
      isPhysical: stage.quality.hasPhysicalSkin,
      source,
      restPose: bodyManifest?.restPose ?? new Map(),
      events,
    });
    await slot.setView(view);
    return {
      view,
      close: () => {
        slot.release();
        view.dispose();
      },
    };
  } catch (error) {
    slot.release();
    throw error;
  }
}

export async function mountExercise(
  options: MountOptions<ExerciseViewEvents> & { exerciseId: string },
): Promise<Mounted<ExerciseView> | null> {
  const { host, keyboard, isCalm, events, exerciseId, signal } = options;
  const exercise = findExercise(exerciseId);
  const asset = bodyManifest?.exercises.get(exerciseId);
  if (!exercise || !asset) throw new Error(`El ejercicio ${exerciseId} no tiene animación`);
  const stage = sharedStage();
  const slot = stage.open(host, options.stageEvents);
  try {
    const [source, movement, equipment] = await Promise.all([
      loadBody(stage, options.onProgress),
      stage.library.loadExercise(asset),
      asset.equipment.length > 0 ? stage.library.loadEquipment() : null,
    ]);
    const [clip] = movement.animations;
    if (!clip) throw new Error(`El ejercicio ${exerciseId} no trae movimiento`);
    if (signal.aborted) {
      slot.release();
      return null;
    }
    const view = new ExerciseView({
      slot,
      host,
      keyboard,
      isCalm,
      shadowSize: stage.quality.shadowSize,
      isPhysical: stage.quality.hasPhysicalSkin,
      source,
      equipment: equipment?.scene ?? null,
      clip,
      asset,
      exercise,
      events,
    });
    await slot.setView(view);
    return {
      view,
      close: () => {
        slot.release();
        view.dispose();
      },
    };
  } catch (error) {
    slot.release();
    throw error;
  }
}
