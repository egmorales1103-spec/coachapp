export type Vector = readonly [x: number, y: number, z: number];

export interface OrbitPose {
  azimuth: number;
  elevation: number;
  distance: number;
  target: Vector;
}

export interface OrbitLimits {
  minElevation: number;
  maxElevation: number;
  minDistance: number;
  maxDistance: number;
  targetRadius: number;
  targetBottom: number;
  targetTop: number;
}

const FULL_TURN = Math.PI * 2;
const INERTIA_DECAY_PER_SECOND = 4.2;
const MIN_ANGULAR_SPEED = 0.02;
const MAX_ANGULAR_SPEED = 9;
const EDGE_RESISTANCE = 0.32;
const EDGE_SPRING_PER_SECOND = 14;
const MAX_OVERSHOOT = 0.16;
const ZOOM_EASE_PER_SECOND = 16;
const ZOOM_EPSILON = 0.0006;
export const TRAVEL_SECONDS = 0.85;

export const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

export const wrapAngle = (angle: number): number => {
  const wrapped = (((angle + Math.PI) % FULL_TURN) + FULL_TURN) % FULL_TURN;
  return wrapped - Math.PI;
};

const mix = (from: number, to: number, amount: number): number => from + (to - from) * amount;

const mixVector = (from: Vector, to: Vector, amount: number): Vector => [
  mix(from[0], to[0], amount),
  mix(from[1], to[1], amount),
  mix(from[2], to[2], amount),
];

export const easeTravel = (progress: number): number => {
  const amount = clamp(progress, 0, 1);
  return amount * amount * amount * (amount * (amount * 6 - 15) + 10);
};

export function mixPose(from: OrbitPose, to: OrbitPose, progress: number): OrbitPose {
  const amount = easeTravel(progress);
  return {
    azimuth: from.azimuth + wrapAngle(to.azimuth - from.azimuth) * amount,
    elevation: mix(from.elevation, to.elevation, amount),
    distance: Math.exp(mix(Math.log(from.distance), Math.log(to.distance), amount)),
    target: mixVector(from.target, to.target, amount),
  };
}

export function cameraPosition({ azimuth, elevation, distance, target }: OrbitPose): Vector {
  const flat = Math.cos(elevation) * distance;
  return [
    target[0] + Math.sin(azimuth) * flat,
    target[1] + Math.sin(elevation) * distance,
    target[2] + Math.cos(azimuth) * flat,
  ];
}

interface Travel {
  from: OrbitPose;
  to: OrbitPose;
  elapsed: number;
  seconds: number;
}

export class OrbitRig {
  #pose: OrbitPose;
  #limits: OrbitLimits;
  #travel: Travel | null = null;
  #spin = { azimuth: 0, elevation: 0 };
  #isHeld = false;
  #goalDistance: number;
  #goalTarget: Vector;

  constructor(pose: OrbitPose, limits: OrbitLimits) {
    this.#pose = pose;
    this.#limits = limits;
    this.#goalDistance = pose.distance;
    this.#goalTarget = pose.target;
  }

  get pose(): OrbitPose {
    return this.#pose;
  }

  get goal(): OrbitPose {
    if (this.#travel) return this.#travel.to;
    return { ...this.#pose, distance: this.#goalDistance, target: this.#goalTarget };
  }

  get isTravelling(): boolean {
    return this.#travel !== null;
  }

  setLimits(limits: OrbitLimits): void {
    this.#limits = limits;
  }

  place(pose: OrbitPose): void {
    this.#travel = null;
    this.#stopSpin();
    this.#setPose({ ...pose, azimuth: wrapAngle(pose.azimuth) });
  }

  travelTo(pose: OrbitPose, seconds = TRAVEL_SECONDS): void {
    this.#stopSpin();
    if (seconds <= 0) {
      this.place(pose);
      return;
    }
    this.#travel = { from: this.#pose, to: pose, elapsed: 0, seconds };
  }

  grab(): void {
    this.#isHeld = true;
    this.#stopSpin();
    if (!this.#travel) return;
    this.#travel = null;
    this.#setPose(this.#pose);
  }

  rotateBy(azimuth: number, elevation: number): void {
    const { minElevation, maxElevation } = this.#limits;
    const current = this.#pose.elevation;
    const pushesOut =
      (current > maxElevation && elevation > 0) || (current < minElevation && elevation < 0);
    const applied = pushesOut ? elevation * EDGE_RESISTANCE : elevation;
    this.#pose = {
      ...this.#pose,
      azimuth: wrapAngle(this.#pose.azimuth + azimuth),
      elevation: clamp(
        current + applied,
        minElevation - MAX_OVERSHOOT,
        maxElevation + MAX_OVERSHOOT,
      ),
    };
  }

  release(azimuthSpeed: number, elevationSpeed: number): void {
    this.#isHeld = false;
    this.#spin = {
      azimuth: clamp(azimuthSpeed, -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED),
      elevation: clamp(elevationSpeed, -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED),
    };
  }

  zoomBy(factor: number, focus: Vector | null = null, isImmediate = false): void {
    if (this.#travel) this.grab();
    this.#isHeld = isImmediate;
    const { minDistance, maxDistance } = this.#limits;
    const next = clamp(this.#goalDistance * factor, minDistance, maxDistance);
    const ratio = next / this.#goalDistance;
    if (focus) this.#goalTarget = this.#limitTarget(mixVector(focus, this.#goalTarget, ratio));
    this.#goalDistance = next;
    if (isImmediate) {
      this.#pose = { ...this.#pose, distance: next, target: this.#goalTarget };
    }
  }

  panBy(right: number, up: number): void {
    const { azimuth } = this.#pose;
    const move = (target: Vector): Vector =>
      this.#limitTarget([
        target[0] + Math.cos(azimuth) * right,
        target[1] + up,
        target[2] - Math.sin(azimuth) * right,
      ]);
    this.#goalTarget = move(this.#goalTarget);
    this.#pose = { ...this.#pose, target: move(this.#pose.target) };
  }

  canZoom(factor: number): boolean {
    const { minDistance, maxDistance } = this.#limits;
    const next = clamp(this.#goalDistance * factor, minDistance, maxDistance);
    return Math.abs(next / this.#goalDistance - 1) > ZOOM_EPSILON;
  }

  step(seconds: number): boolean {
    if (this.#travel) return this.#stepTravel(this.#travel, seconds);
    const isZooming = this.#stepZoom(seconds);
    if (this.#isHeld) return isZooming;
    const isSpinning = this.#stepSpin(seconds);
    const isSpringing = this.#stepEdge(seconds);
    return isZooming || isSpinning || isSpringing;
  }

  #setPose(pose: OrbitPose): void {
    this.#pose = pose;
    this.#goalDistance = pose.distance;
    this.#goalTarget = pose.target;
  }

  #stopSpin(): void {
    this.#spin = { azimuth: 0, elevation: 0 };
  }

  #limitTarget([x, y, z]: Vector): Vector {
    const { targetRadius, targetBottom, targetTop } = this.#limits;
    const reach = Math.hypot(x, z);
    const scale = reach > targetRadius ? targetRadius / reach : 1;
    return [x * scale, clamp(y, targetBottom, targetTop), z * scale];
  }

  #stepTravel(travel: Travel, seconds: number): boolean {
    travel.elapsed += seconds;
    const progress = travel.elapsed / travel.seconds;
    if (progress >= 1) {
      this.#travel = null;
      this.#setPose({ ...travel.to, azimuth: wrapAngle(travel.to.azimuth) });
      return false;
    }
    this.#pose = mixPose(travel.from, travel.to, progress);
    return true;
  }

  #stepZoom(seconds: number): boolean {
    const { distance, target } = this.#pose;
    const shift = Math.hypot(
      this.#goalTarget[0] - target[0],
      this.#goalTarget[1] - target[1],
      this.#goalTarget[2] - target[2],
    );
    const isSettled =
      Math.abs(this.#goalDistance / distance - 1) < ZOOM_EPSILON && shift < ZOOM_EPSILON;
    if (isSettled) {
      this.#pose = { ...this.#pose, distance: this.#goalDistance, target: this.#goalTarget };
      return false;
    }
    const amount = 1 - Math.exp(-ZOOM_EASE_PER_SECOND * seconds);
    this.#pose = {
      ...this.#pose,
      distance: mix(distance, this.#goalDistance, amount),
      target: mixVector(target, this.#goalTarget, amount),
    };
    return true;
  }

  #stepSpin(seconds: number): boolean {
    const { azimuth, elevation } = this.#spin;
    if (Math.hypot(azimuth, elevation) < MIN_ANGULAR_SPEED) {
      this.#stopSpin();
      return false;
    }
    this.rotateBy(azimuth * seconds, elevation * seconds);
    const kept = Math.exp(-INERTIA_DECAY_PER_SECOND * seconds);
    this.#spin = { azimuth: azimuth * kept, elevation: elevation * kept };
    return true;
  }

  #stepEdge(seconds: number): boolean {
    const { minElevation, maxElevation } = this.#limits;
    const { elevation } = this.#pose;
    const allowed = clamp(elevation, minElevation, maxElevation);
    if (allowed === elevation) return false;
    this.#spin = { ...this.#spin, elevation: 0 };
    const amount = 1 - Math.exp(-EDGE_SPRING_PER_SECOND * seconds);
    const next = mix(elevation, allowed, amount);
    const isSettled = Math.abs(next - allowed) < 0.0005;
    this.#pose = { ...this.#pose, elevation: isSettled ? allowed : next };
    return !isSettled;
  }
}

const GOLDEN_TURN = Math.PI * (3 - Math.sqrt(5));

export const spreadDirections = (count: number): Vector[] =>
  Array.from({ length: count }, (_, index) => {
    const height = 1 - (2 * index + 1) / count;
    const radius = Math.sqrt(1 - height * height);
    const turn = GOLDEN_TURN * index;
    return [Math.cos(turn) * radius, height, Math.sin(turn) * radius];
  });
