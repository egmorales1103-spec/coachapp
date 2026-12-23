import type { measureVisibility } from './visibility';

declare global {
  interface Window {
    measureVisibility: typeof measureVisibility;
  }
}

export function exposeVisibility(): void {
  window.measureVisibility = async (exerciseId, angles) =>
    (await import('./visibility')).measureVisibility(exerciseId, angles);
}
