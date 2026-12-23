import {
  type Object3D,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  type Vector3,
  type WebGLRenderer,
} from 'three';
import type { Lens } from '../logic/framing';
import { cameraAxes } from '../logic/framing';
import { GestureTracker, type PointerSample } from '../logic/gestures';
import {
  cameraPosition,
  type OrbitLimits,
  type OrbitPose,
  OrbitRig,
  type Vector,
  wrapAngle,
} from '../logic/orbit';
import { Ground } from './ground';
import type { StageSlot, StageView } from './render-stage';
import { StudioLights } from './studio';

const DEGREE = Math.PI / 180;
export const FIELD_OF_VIEW = 24 * DEGREE;
const NEAR = 0.05;
const FAR = 30;
const RADIANS_PER_WIDTH = Math.PI * 1.15;
const RADIANS_PER_HEIGHT = Math.PI * 0.75;
const WHEEL_ZOOM = 0.0011;
const LINE_HEIGHT = 16;
const LONGEST_WHEEL = 160;
const KEY_TURN = 14 * DEGREE;
const KEY_ZOOM = 0.82;
const KEY_TRAVEL_SECONDS = 0.28;
const ENVIRONMENT_STRENGTH = 0.62;

export abstract class OrbitView implements StageView {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FIELD_OF_VIEW / DEGREE, 1, NEAR, FAR);
  protected readonly rig: OrbitRig;
  protected readonly lights: StudioLights;
  protected readonly ground = new Ground();
  protected readonly slot: StageSlot;
  protected readonly host: HTMLElement;
  protected readonly gestures: GestureTracker;
  protected readonly isCalm: boolean;
  protected width = 1;
  protected height = 1;
  readonly #raycaster = new Raycaster();
  readonly #listeners = new AbortController();
  readonly #keyboard: HTMLElement | null;
  #isPoseStale = true;
  #lightAzimuth = Number.NaN;

  constructor(options: {
    slot: StageSlot;
    host: HTMLElement;
    keyboard: HTMLElement | null;
    isCalm: boolean;
    shadowSize: number;
    pose: OrbitPose;
    limits: OrbitLimits;
  }) {
    this.slot = options.slot;
    this.host = options.host;
    this.#keyboard = options.keyboard;
    this.isCalm = options.isCalm;
    this.rig = new OrbitRig(options.pose, options.limits);
    this.lights = new StudioLights(options.shadowSize);
    this.scene.environmentIntensity = ENVIRONMENT_STRENGTH;
    this.scene.add(this.lights.group, this.ground.group);
    this.gestures = new GestureTracker({
      onGrab: () => {
        this.rig.grab();
        this.onManualMove();
      },
      onRotate: (deltaX, deltaY) => {
        this.rig.rotateBy(this.#turnFor(deltaX), this.#tiltFor(deltaY));
        this.slot.invalidate();
      },
      onPinch: (scale, x, y) => {
        this.rig.zoomBy(1 / scale, this.focusAt(x, y), true);
        this.slot.invalidate();
      },
      onPan: (deltaX, deltaY) => {
        const unit = this.#metersPerPixel();
        this.rig.panBy(-deltaX * unit, deltaY * unit);
        this.slot.invalidate();
      },
      onRelease: (speedX, speedY) => {
        this.rig.release(
          this.isCalm ? 0 : this.#turnFor(speedX),
          this.isCalm ? 0 : this.#tiltFor(speedY),
        );
        this.slot.invalidate();
      },
      onTap: (x, y, isTouch) => this.onTap(x, y, isTouch),
    });
    this.#listen();
  }

  protected get lens(): Lens {
    return { fieldOfView: FIELD_OF_VIEW, aspect: this.width / this.height };
  }

  zoom(direction: 1 | -1): void {
    this.rig.zoomBy(direction === 1 ? KEY_ZOOM : 1 / KEY_ZOOM);
    this.onManualMove();
    this.slot.invalidate();
  }

  turnTo(degrees: number): void {
    const turn = wrapAngle(degrees * DEGREE - this.rig.goal.azimuth);
    this.turn(turn / KEY_TURN, 0);
  }

  turn(horizontal: number, vertical: number): void {
    const { goal } = this.rig;
    this.rig.travelTo(
      {
        ...goal,
        azimuth: goal.azimuth + horizontal * KEY_TURN,
        elevation: this.limitElevation(goal.elevation + vertical * KEY_TURN),
      },
      this.isCalm ? 0 : KEY_TRAVEL_SECONDS,
    );
    this.onManualMove();
    this.slot.invalidate();
  }

  step(seconds: number): boolean {
    const isTurning = this.rig.step(seconds);
    const isActing = this.stepScene(seconds);
    const { pose } = this.rig;
    this.camera.position.set(...cameraPosition(pose));
    const { back } = cameraAxes(pose.azimuth, pose.elevation);
    this.camera.lookAt(
      this.camera.position.x - back[0],
      this.camera.position.y - back[1],
      this.camera.position.z - back[2],
    );
    this.camera.updateMatrixWorld();
    return isTurning || isActing;
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.onResize();
  }

  prepare(renderer: WebGLRenderer): void {
    const { azimuth } = this.rig.pose;
    if (azimuth !== this.#lightAzimuth) {
      this.#lightAzimuth = azimuth;
      this.lights.turn(azimuth);
      this.scene.environmentRotation.y = azimuth;
      renderer.shadowMap.needsUpdate = true;
    }
    if (!this.#isPoseStale) return;
    this.#isPoseStale = false;
    renderer.shadowMap.needsUpdate = true;
    this.ground.renderContact(renderer, this.scene);
  }

  afterRender(): void {}

  dispose(): void {
    this.#listeners.abort();
    this.ground.dispose();
    this.lights.dispose();
    this.scene.clear();
  }

  refreshShadows(): void {
    this.#isPoseStale = true;
  }

  protected abstract stepScene(seconds: number): boolean;
  protected abstract onResize(): void;
  protected abstract limitElevation(elevation: number): number;
  protected onManualMove(): void {}
  protected onTap(_x: number, _y: number, _isTouch: boolean): void {}
  protected onHover(_x: number | null, _y: number | null): void {}
  protected focusAt(_x: number, _y: number): Vector | null {
    return null;
  }

  protected cast(x: number, y: number, objects: Object3D[]) {
    this.#raycaster.setFromCamera(
      new Vector2((x / this.width) * 2 - 1, 1 - (y / this.height) * 2),
      this.camera,
    );
    return this.#raycaster.intersectObjects(objects, false);
  }

  protected isInSight(
    eye: Vector3,
    point: Vector3,
    target: Object3D,
    objects: Object3D[],
  ): boolean {
    this.#raycaster.set(eye, point.clone().sub(eye).normalize());
    return this.#raycaster.intersectObjects(objects, false)[0]?.object === target;
  }

  #turnFor(pixels: number): number {
    return (-pixels / this.width) * RADIANS_PER_WIDTH * Math.min(1, this.width / 520 + 0.25);
  }

  #tiltFor(pixels: number): number {
    return (pixels / this.height) * RADIANS_PER_HEIGHT;
  }

  #metersPerPixel(): number {
    return (2 * Math.tan(FIELD_OF_VIEW / 2) * this.rig.pose.distance) / this.height;
  }

  #sample(event: PointerEvent): PointerSample {
    const { left, top } = this.host.getBoundingClientRect();
    return {
      id: event.pointerId,
      x: event.clientX - left,
      y: event.clientY - top,
      time: event.timeStamp,
      isTouch: event.pointerType !== 'mouse',
    };
  }

  #listen(): void {
    const { signal } = this.#listeners;
    const { host } = this;
    host.addEventListener(
      'pointerdown',
      (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        this.slot.activate();
        if (event.pointerType === 'mouse') this.#keyboard?.focus({ preventScroll: true });
        host.setPointerCapture(event.pointerId);
        this.gestures.press(this.#sample(event));
      },
      { signal },
    );
    host.addEventListener(
      'pointermove',
      (event) => {
        const sample = this.#sample(event);
        this.gestures.move(sample);
        if (!sample.isTouch) this.onHover(sample.x, sample.y);
      },
      { signal },
    );
    host.addEventListener('pointerup', (event) => this.gestures.lift(this.#sample(event)), {
      signal,
    });
    host.addEventListener('pointercancel', (event) => this.gestures.cancel(event.pointerId), {
      signal,
    });
    host.addEventListener('mousedown', (event) => event.preventDefault(), { signal });
    host.addEventListener('pointerenter', () => this.slot.activate(), { signal });
    host.addEventListener('pointerleave', () => this.onHover(null, null), { signal });
    host.addEventListener('wheel', (event) => this.#wheel(event), { signal, passive: false });
  }

  #wheel(event: WheelEvent): void {
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE_HEIGHT : 1;
    const delta = Math.max(-LONGEST_WHEEL, Math.min(LONGEST_WHEEL, event.deltaY * pixels));
    const factor = Math.exp(delta * WHEEL_ZOOM * (event.ctrlKey ? 5 : 1));
    if (!this.rig.canZoom(factor)) {
      if (event.ctrlKey) event.preventDefault();
      return;
    }
    event.preventDefault();
    const { left, top } = this.host.getBoundingClientRect();
    this.rig.zoomBy(factor, this.focusAt(event.clientX - left, event.clientY - top));
    this.onManualMove();
    this.slot.invalidate();
  }
}
