import {
  ACESFilmicToneMapping,
  type PerspectiveCamera,
  type Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { type Quality, ResolutionGovernor } from '../logic/quality';
import { AssetLibrary } from './asset-library';
import { deviceQuality } from './device';
import { createStudioEnvironment, STUDIO_SHADOW_TYPE } from './studio';

export interface StageView {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  step: (seconds: number) => boolean;
  resize: (width: number, height: number) => void;
  prepare: (renderer: WebGLRenderer) => void;
  afterRender: () => void;
}

export interface StageSlotEvents {
  onContextLost: () => void;
  onContextRestored: () => void;
}

export interface StageSlot {
  invalidate: () => void;
  activate: () => void;
  setView: (view: StageView) => Promise<void>;
  release: () => void;
}

interface Slot {
  host: HTMLElement;
  view: StageView | null;
  events: StageSlotEvents;
  still: HTMLCanvasElement;
  isOnScreen: boolean;
  stopObserving: () => void;
}

const EXPOSURE = 1;
const LONGEST_STEP_SECONDS = 0.05;
const FIRST_STEP_SECONDS = 1 / 60;
const IDLE_DISPOSE_MS = 15_000;

export class RenderStage {
  readonly library = new AssetLibrary();
  readonly quality: Quality = deviceQuality();
  readonly renderer: WebGLRenderer;
  readonly #governor = new ResolutionGovernor();
  readonly #slots: Slot[] = [];
  readonly #onDispose: () => void;
  #environment: ReturnType<typeof createStudioEnvironment>;
  #active: Slot | null = null;
  #frame = 0;
  #lastTime: number | null = null;
  #width = 0;
  #height = 0;
  #pixelRatio = 0;
  #isLost = false;
  #isDisposed = false;
  #idleTimer: number | null = null;

  constructor(onDispose: () => void) {
    this.#onDispose = onDispose;
    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: true,
    });
    const { renderer } = this;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = STUDIO_SHADOW_TYPE;
    renderer.shadowMap.autoUpdate = false;
    renderer.info.autoReset = false;
    renderer.setClearAlpha(0);
    this.#environment = createStudioEnvironment(renderer);
    const { domElement } = renderer;
    domElement.setAttribute('aria-hidden', 'true');
    domElement.addEventListener('webglcontextlost', this.#handleLost);
    domElement.addEventListener('webglcontextrestored', this.#handleRestored);
    document.addEventListener('visibilitychange', this.#handleVisibility);
  }

  get isLost(): boolean {
    return this.#isLost;
  }

  open(host: HTMLElement, events: StageSlotEvents): StageSlot {
    if (this.#idleTimer !== null) window.clearTimeout(this.#idleTimer);
    this.#idleTimer = null;
    const slot = this.#createSlot(host, events);
    this.#slots.push(slot);
    this.#activate(slot);
    return {
      invalidate: () => {
        if (slot === this.#active) this.#request();
      },
      activate: () => this.#activate(slot),
      setView: (view) => this.#setView(slot, view),
      release: () => this.#release(slot),
    };
  }

  #createSlot(host: HTMLElement, events: StageSlotEvents): Slot {
    const slot: Slot = {
      host,
      view: null,
      events,
      still: document.createElement('canvas'),
      isOnScreen: true,
      stopObserving: () => {
        visibility.disconnect();
        size.disconnect();
      },
    };
    slot.still.setAttribute('aria-hidden', 'true');
    const visibility = new IntersectionObserver((entries) => {
      slot.isOnScreen = entries.at(-1)?.isIntersecting ?? true;
      if (slot === this.#active) this.#request();
    });
    const size = new ResizeObserver(() => {
      if (slot === this.#active) this.#request();
    });
    visibility.observe(host);
    size.observe(host);
    return slot;
  }

  async #setView(slot: Slot, view: StageView): Promise<void> {
    view.scene.environment = this.#environment.texture;
    this.#fitCamera(slot, view);
    await this.renderer.compileAsync(view.scene, view.camera);
    if (!this.#slots.includes(slot)) return;
    slot.view = view;
    if (slot === this.#active) this.#draw(FIRST_STEP_SECONDS);
    this.#request();
  }

  #fitCamera({ host }: Slot, view: StageView): void {
    const width = Math.max(host.clientWidth, 1);
    const height = Math.max(host.clientHeight, 1);
    view.camera.aspect = width / height;
    view.camera.updateProjectionMatrix();
    view.resize(width, height);
  }

  #activate(slot: Slot): void {
    if (slot === this.#active) return;
    if (this.#active) this.#freeze(this.#active);
    this.#active = slot;
    this.#width = 0;
    slot.still.remove();
    slot.host.append(this.renderer.domElement);
    this.#lastTime = null;
    this.#request();
  }

  #freeze(slot: Slot): void {
    const { domElement } = this.renderer;
    if (!slot.view || domElement.width === 0 || this.#isLost) return;
    this.renderer.render(slot.view.scene, slot.view.camera);
    slot.still.width = domElement.width;
    slot.still.height = domElement.height;
    slot.still.getContext('2d')?.drawImage(domElement, 0, 0);
    slot.host.append(slot.still);
  }

  #release(slot: Slot): void {
    const index = this.#slots.indexOf(slot);
    if (index < 0) return;
    this.#slots.splice(index, 1);
    slot.stopObserving();
    slot.still.remove();
    if (slot === this.#active) {
      this.#active = null;
      this.renderer.domElement.remove();
      const next = this.#slots.at(-1);
      if (next) this.#activate(next);
    }
    if (this.#slots.length === 0 && !this.#isDisposed) {
      window.cancelAnimationFrame(this.#frame);
      this.#frame = 0;
      this.#idleTimer = window.setTimeout(() => this.dispose(), IDLE_DISPOSE_MS);
    }
  }

  dispose(): void {
    if (this.#isDisposed) return;
    this.#isDisposed = true;
    if (this.#idleTimer !== null) window.clearTimeout(this.#idleTimer);
    window.cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#onDispose();
    const { domElement } = this.renderer;
    domElement.removeEventListener('webglcontextlost', this.#handleLost);
    domElement.removeEventListener('webglcontextrestored', this.#handleRestored);
    document.removeEventListener('visibilitychange', this.#handleVisibility);
    this.library.dispose();
    this.#environment.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  #request(): void {
    if (this.#frame !== 0 || this.#isLost || this.#isDisposed) return;
    this.#frame = window.requestAnimationFrame(this.#tick);
  }

  readonly #tick = (now: number): void => {
    this.#frame = 0;
    const slot = this.#active;
    if (!slot?.view || !slot.isOnScreen || document.hidden || this.#isLost) {
      this.#lastTime = null;
      this.#governor.pause();
      return;
    }
    const elapsed = this.#lastTime === null ? null : now - this.#lastTime;
    if (elapsed !== null) this.#governor.record(elapsed);
    const seconds =
      elapsed === null ? FIRST_STEP_SECONDS : Math.min(elapsed / 1000, LONGEST_STEP_SECONDS);
    if (this.#draw(seconds)) {
      this.#lastTime = now;
      this.#request();
      return;
    }
    this.#lastTime = null;
    this.#governor.pause();
  };

  #draw(seconds: number): boolean {
    const slot = this.#active;
    if (!slot?.view) return false;
    const { view } = slot;
    const isResized =
      slot.host.clientWidth !== this.#width || slot.host.clientHeight !== this.#height;
    if (isResized) this.#fitCamera(slot, view);
    const isMoving = view.step(seconds);
    this.#fitCanvas(slot, isMoving ? this.#governor.scale : 1);
    this.renderer.info.reset();
    view.prepare(this.renderer);
    this.renderer.render(view.scene, view.camera);
    view.afterRender();
    return isMoving;
  }

  #fitCanvas({ host }: Slot, scale: number): void {
    const width = Math.max(host.clientWidth, 1);
    const height = Math.max(host.clientHeight, 1);
    const pixelRatio = Math.min(window.devicePixelRatio, this.quality.maxPixelRatio) * scale;
    if (width === this.#width && height === this.#height && pixelRatio === this.#pixelRatio) return;
    this.#width = width;
    this.#height = height;
    this.#pixelRatio = pixelRatio;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
  }

  readonly #handleVisibility = (): void => {
    if (!document.hidden) this.#request();
  };

  readonly #handleLost = (event: Event): void => {
    event.preventDefault();
    this.#isLost = true;
    for (const { events } of this.#slots) events.onContextLost();
  };

  readonly #handleRestored = (): void => {
    this.#isLost = false;
    this.#environment.dispose();
    this.#environment = createStudioEnvironment(this.renderer);
    for (const { view, events } of this.#slots) {
      if (view) view.scene.environment = this.#environment.texture;
      events.onContextRestored();
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.#request();
  };
}

let current: RenderStage | null = null;

export const activeStage = (): RenderStage | null => current;

export function sharedStage(): RenderStage {
  if (current?.isLost) current.dispose();
  current ??= new RenderStage(() => {
    current = null;
  });
  return current;
}
