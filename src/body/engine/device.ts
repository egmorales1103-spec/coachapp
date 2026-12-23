import { chooseQuality, type DeviceTraits, type Quality } from '../logic/quality';

interface DeviceHints {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
}

export function readDevice(): DeviceTraits {
  const { deviceMemory, connection }: DeviceHints = navigator as DeviceHints;
  return {
    isTouch: window.matchMedia('(pointer: coarse)').matches,
    cores: navigator.hardwareConcurrency || 4,
    memoryGigabytes: deviceMemory ?? null,
    savesData: connection?.saveData ?? false,
  };
}

export const deviceQuality = (): Quality => chooseQuality(readDevice());
