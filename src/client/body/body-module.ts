import type { ComponentType } from 'react';
import type { MuscleId } from '../../shared/platform/muscles';

export interface BodyViewerProps {
  selectedMuscle: MuscleId | null;
  onSelectMuscle: (muscle: MuscleId | null) => void;
}

export interface ExerciseViewerProps {
  exerciseId: string;
}

export interface BodyModule {
  BodyViewer?: ComponentType<BodyViewerProps>;
  ExerciseViewer?: ComponentType<ExerciseViewerProps>;
  animatedExerciseIds?: readonly string[];
  offlineFileUrls?: () => string[];
}

const modules = import.meta.glob<BodyModule>('../../body/index.{ts,tsx}');

let loading: Promise<BodyModule> | null = null;

export const isBodyModuleAvailable = (): boolean => Object.keys(modules).length > 0;

export function loadBodyModule(): Promise<BodyModule> {
  const [load] = Object.values(modules);
  if (!load) return Promise.resolve({});
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}
