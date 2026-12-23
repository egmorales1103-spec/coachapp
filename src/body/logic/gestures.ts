export interface PointerSample {
  id: number;
  x: number;
  y: number;
  time: number;
  isTouch: boolean;
}

export interface GestureHandlers {
  onGrab: () => void;
  onRotate: (deltaX: number, deltaY: number) => void;
  onPinch: (scale: number, centerX: number, centerY: number) => void;
  onPan: (deltaX: number, deltaY: number) => void;
  onRelease: (speedX: number, speedY: number) => void;
  onTap: (x: number, y: number, isTouch: boolean) => void;
}

const TOUCH_SLOP = 10;
const MOUSE_SLOP = 4;
const MAX_TAP_MS = 600;
const SPEED_WINDOW_MS = 90;

interface Press extends PointerSample {
  startX: number;
  startY: number;
  startTime: number;
}

interface Movement {
  x: number;
  y: number;
  time: number;
}

export class GestureTracker {
  #presses = new Map<number, Press>();
  #handlers: GestureHandlers;
  #isDragging = false;
  #canTap = false;
  #trail: Movement[] = [];

  constructor(handlers: GestureHandlers) {
    this.#handlers = handlers;
  }

  get isActive(): boolean {
    return this.#presses.size > 0;
  }

  get isDragging(): boolean {
    return this.#isDragging;
  }

  press(sample: PointerSample): void {
    this.#presses.set(sample.id, {
      ...sample,
      startX: sample.x,
      startY: sample.y,
      startTime: sample.time,
    });
    this.#canTap = this.#presses.size === 1;
    this.#isDragging = this.#presses.size > 1;
    this.#trail = [];
    if (this.#isDragging) this.#handlers.onGrab();
  }

  move(sample: PointerSample): void {
    const press = this.#presses.get(sample.id);
    if (!press) return;
    if (this.#presses.size > 1) {
      this.#movePair(press, sample);
      return;
    }
    if (!this.#isDragging) {
      const slop = press.isTouch ? TOUCH_SLOP : MOUSE_SLOP;
      if (Math.hypot(sample.x - press.startX, sample.y - press.startY) < slop) return;
      this.#isDragging = true;
      this.#canTap = false;
      this.#presses.set(sample.id, { ...press, ...sample });
      this.#handlers.onGrab();
      return;
    }
    const deltaX = sample.x - press.x;
    const deltaY = sample.y - press.y;
    this.#presses.set(sample.id, { ...press, ...sample });
    this.#trail.push({ x: deltaX, y: deltaY, time: sample.time });
    this.#handlers.onRotate(deltaX, deltaY);
  }

  lift(sample: PointerSample): void {
    const press = this.#presses.get(sample.id);
    if (!press) return;
    this.#presses.delete(sample.id);
    if (this.#presses.size > 0) {
      this.#trail = [];
      return;
    }
    if (this.#canTap && sample.time - press.startTime <= MAX_TAP_MS) {
      this.#handlers.onTap(sample.x, sample.y, press.isTouch);
    } else if (this.#isDragging) {
      const { x, y } = this.#speed(sample.time);
      this.#handlers.onRelease(x, y);
    }
    this.#isDragging = false;
  }

  cancel(id: number): void {
    if (!this.#presses.delete(id) || this.#presses.size > 0) return;
    if (this.#isDragging) this.#handlers.onRelease(0, 0);
    this.#isDragging = false;
    this.#canTap = false;
  }

  #speed(now: number): { x: number; y: number } {
    const recent = this.#trail.filter(({ time }) => now - time <= SPEED_WINDOW_MS);
    const [first] = recent;
    if (!first || recent.length < 2) return { x: 0, y: 0 };
    const seconds = Math.max(now - first.time, 16) / 1000;
    return {
      x: recent.reduce((total, { x }) => total + x, 0) / seconds,
      y: recent.reduce((total, { y }) => total + y, 0) / seconds,
    };
  }

  #movePair(press: Press, sample: PointerSample): void {
    const other = [...this.#presses.values()].find(({ id }) => id !== press.id);
    if (!other) return;
    const before = Math.hypot(press.x - other.x, press.y - other.y);
    const after = Math.hypot(sample.x - other.x, sample.y - other.y);
    this.#presses.set(sample.id, { ...press, ...sample });
    this.#handlers.onPan((sample.x - press.x) / 2, (sample.y - press.y) / 2);
    if (before > 0 && after > 0) {
      this.#handlers.onPinch(after / before, (sample.x + other.x) / 2, (sample.y + other.y) / 2);
    }
  }
}
