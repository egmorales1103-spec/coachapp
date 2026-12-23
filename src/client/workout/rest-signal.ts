const VIBRATION_PATTERN = [220, 120, 220];
const TONES = [
  { frequency: 660, startsAt: 0 },
  { frequency: 880, startsAt: 0.18 },
];
const TONE_SECONDS = 0.16;
const TONE_VOLUME = 0.18;

let audio: AudioContext | null = null;

export function unlockRestSound(): void {
  if (typeof AudioContext === 'undefined') return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') void audio.resume();
}

function playTones(context: AudioContext): void {
  for (const { frequency, startsAt } of TONES) {
    const oscillator = context.createOscillator();
    const volume = context.createGain();
    const start = context.currentTime + startsAt;
    oscillator.frequency.value = frequency;
    volume.gain.setValueAtTime(TONE_VOLUME, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + TONE_SECONDS);
    oscillator.connect(volume).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + TONE_SECONDS);
  }
}

export function signalRestEnd(): void {
  if ('vibrate' in navigator) navigator.vibrate(VIBRATION_PATTERN);
  if (audio?.state === 'running') playTones(audio);
}
