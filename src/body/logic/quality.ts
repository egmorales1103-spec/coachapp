import type { DetailLevel } from './manifest';

export interface DeviceTraits {
  isTouch: boolean;
  cores: number;
  memoryGigabytes: number | null;
  savesData: boolean;
}

export interface Quality {
  detail: DetailLevel;
  maxPixelRatio: number;
  hasPhysicalSkin: boolean;
  shadowSize: number;
}

const QUALITIES: Readonly<Record<DetailLevel, Quality>> = {
  high: { detail: 'high', maxPixelRatio: 2, hasPhysicalSkin: true, shadowSize: 2048 },
  medium: { detail: 'medium', maxPixelRatio: 2, hasPhysicalSkin: true, shadowSize: 1024 },
  low: { detail: 'low', maxPixelRatio: 1.75, hasPhysicalSkin: false, shadowSize: 1024 },
};

export function chooseDetail({
  isTouch,
  cores,
  memoryGigabytes,
  savesData,
}: DeviceTraits): DetailLevel {
  if (savesData) return 'low';
  if (isTouch) {
    return cores >= 8 && (memoryGigabytes ?? 8) >= 6 ? 'medium' : 'low';
  }
  if (cores >= 6 && (memoryGigabytes ?? 8) >= 8) return 'high';
  return cores >= 4 ? 'medium' : 'low';
}

export const chooseQuality = (traits: DeviceTraits): Quality => QUALITIES[chooseDetail(traits)];

const WINDOW = 24;
const SLOW_FRAME_MS = 21;
const FAST_FRAME_MS = 18.5;
const MIN_SCALE = 0.5;
const STEP_DOWN = 0.84;
const STEP_UP = 1.12;
const CALM_WINDOWS = 3;
const MOST_CALM_WINDOWS = 48;
const LONGEST_FRAME_MS = 250;

export class ResolutionGovernor {
  #scale = 1;
  #frames: number[] = [];
  #calm = 0;
  #patience = CALM_WINDOWS;
  #hasJustRisen = false;

  get scale(): number {
    return this.#scale;
  }

  record(frameMs: number): number {
    if (frameMs > LONGEST_FRAME_MS) return this.#scale;
    this.#frames.push(frameMs);
    if (this.#frames.length < WINDOW) return this.#scale;
    const typical = this.#frames.sort((first, second) => first - second)[WINDOW / 2] ?? frameMs;
    this.pause();
    if (typical > SLOW_FRAME_MS) this.#lower();
    else if (typical < FAST_FRAME_MS) this.#rise();
    return this.#scale;
  }

  pause(): void {
    this.#frames = [];
  }

  #lower(): void {
    if (this.#hasJustRisen) this.#patience = Math.min(MOST_CALM_WINDOWS, this.#patience * 2);
    this.#hasJustRisen = false;
    this.#calm = 0;
    this.#scale = Math.max(MIN_SCALE, this.#scale * STEP_DOWN);
  }

  #rise(): void {
    if (this.#scale >= 1) return;
    this.#calm += 1;
    if (this.#calm < this.#patience) return;
    this.#calm = 0;
    this.#hasJustRisen = true;
    this.#scale = Math.min(1, this.#scale * STEP_UP);
  }
}
