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
const FAST_FRAME_MS = 17.4;
const MIN_SCALE = 0.5;
const STEP_DOWN = 0.84;
const STEP_UP = 1.12;
const CALM_WINDOWS = 6;
const LONGEST_FRAME_MS = 250;

export class ResolutionGovernor {
  #scale = 1;
  #total = 0;
  #count = 0;
  #calm = 0;
  #ceiling = 1;

  get scale(): number {
    return this.#scale;
  }

  record(frameMs: number): number {
    if (frameMs > LONGEST_FRAME_MS) return this.#scale;
    this.#total += frameMs;
    this.#count += 1;
    if (this.#count < WINDOW) return this.#scale;
    const average = this.#total / this.#count;
    this.pause();
    if (average > SLOW_FRAME_MS) {
      this.#calm = 0;
      this.#ceiling = Math.max(MIN_SCALE, this.#scale * STEP_DOWN);
      this.#scale = this.#ceiling;
    } else if (average < FAST_FRAME_MS && this.#scale < 1) {
      this.#calm += 1;
      if (this.#calm >= CALM_WINDOWS) {
        this.#calm = 0;
        this.#scale = Math.min(1, this.#ceiling * STEP_UP);
        this.#ceiling = this.#scale;
      }
    }
    return this.#scale;
  }

  pause(): void {
    this.#total = 0;
    this.#count = 0;
  }
}
