export const SPEEDS = [0.25, 0.5, 1] as const;
export type Speed = (typeof SPEEDS)[number];

export const speedLabel = (speed: Speed): string =>
  `${speed.toLocaleString('es-CR', { maximumFractionDigits: 2 })}×`;

export const advance = (time: number, seconds: number, speed: Speed, duration: number): number =>
  (time + seconds * speed) % duration;

export function nextKeyPose(time: number, keyPoses: readonly number[], direction: 1 | -1): number {
  const ordered = [...keyPoses].sort((first, second) => first - second);
  const margin = 0.02;
  const found =
    direction === 1
      ? ordered.find((pose) => pose > time + margin)
      : ordered.findLast((pose) => pose < time - margin);
  return found ?? (direction === 1 ? ordered[0] : ordered.at(-1)) ?? 0;
}
