import { type Intersection, type Mesh, type Object3D, Vector3 } from 'three';
import type { MuscleId } from '../../shared/platform/muscles';
import { clearingAround, OPEN_CLEARING } from '../logic/clearing';
import { type Box, boxCenter, frameBox, projectPoint, touchActionFor } from '../logic/framing';
import { bodyHighlight } from '../logic/highlight';
import { type BodyLayer, isPeeled } from '../logic/layers';
import type { RestPose } from '../logic/manifest';
import {
  type BodyHalf,
  FACING_AZIMUTH,
  type FacingSide,
  facingSide,
  MUSCLE_VIEWS,
  muscleName,
  nearestHalf,
  viewFor,
} from '../logic/muscle-views';
import {
  cameraPosition,
  clamp,
  type OrbitLimits,
  type OrbitPose,
  type Vector,
} from '../logic/orbit';
import { BodyModel, type PartIdentity } from './body-model';
import { type LabelElements, MuscleLabel } from './muscle-label';
import { OrbitView } from './orbit-view';
import { pickNear } from './picker';
import type { StageSlot } from './render-stage';

const OVERVIEW_ELEVATION = 0.035;
const OVERVIEW_MARGINS = { top: 0.05, right: 0.04, left: 0.04 };
const COMPACT_WIDTH = 520;
const CONTROLS_HEIGHT = 68;
const COMPACT_BOTTOM = 0.03;
const FOCUS_MARGINS = { top: 0.16, right: 0.13, bottom: 0.2, left: 0.13 };
const MIN_FOCUS_DISTANCE = 1.05;
const MIN_ELEVATION = -0.2;
const MAX_ELEVATION = 0.9;
const CLOSEST = 0.55;
const FARTHEST_SHARE = 1.06;
const ANCHOR_SAMPLES = 160;
const SIGHT_CHECKS = 24;

export interface BodyViewEvents {
  onPick: (muscle: MuscleId | null) => void;
  onLayer: (layer: BodyLayer) => void;
  onFacing: (side: FacingSide) => void;
  onFramingChange: (isOverview: boolean) => void;
}

interface Options {
  slot: StageSlot;
  host: HTMLElement;
  keyboard: HTMLElement | null;
  labels: LabelElements;
  isCalm: boolean;
  shadowSize: number;
  isPhysical: boolean;
  source: Object3D;
  restPose: RestPose;
  events: BodyViewEvents;
}

const limitsFor = (bounds: Box, farthest: number): OrbitLimits => ({
  minElevation: MIN_ELEVATION,
  maxElevation: MAX_ELEVATION,
  minDistance: CLOSEST,
  maxDistance: farthest * FARTHEST_SHARE,
  targetRadius: 0.32,
  targetBottom: bounds.min[1],
  targetTop: bounds.max[1],
});

export class BodyView extends OrbitView {
  readonly #model: BodyModel;
  readonly #bounds: Box;
  readonly #label: MuscleLabel;
  readonly #events: BodyViewEvents;
  #selected: MuscleId | null = null;
  #hovered: MuscleId | null = null;
  #layer: BodyLayer = 'surface';
  #homeDistance = 0;
  #half: BodyHalf = 'L';
  #anchor: Vector = [0, 0, 0];
  #side: FacingSide = 'front';
  #isFramed = true;
  #hoverPoint: { x: number; y: number } | null = null;

  constructor(options: Options) {
    const model = new BodyModel(options.source, {
      isPhysical: options.isPhysical,
      restPose: options.restPose,
    });
    const { bounds } = model;
    const pose = frameBox(bounds, 0, OVERVIEW_ELEVATION, { fieldOfView: 0.42, aspect: 1 });
    super({ ...options, pose, limits: limitsFor(bounds, pose.distance) });
    this.#model = model;
    this.#bounds = bounds;
    this.#events = options.events;
    this.#label = new MuscleLabel(options.labels);
    this.scene.add(model.root);
  }

  select(muscle: MuscleId | null): void {
    if (muscle === this.#selected) return;
    this.#selected = muscle;
    this.#hovered = null;
    this.#label.hover(null, 0, 0);
    if (muscle && this.#layer === 'deep' && isPeeled(muscle)) this.#showLayer('surface');
    if (muscle) this.#anchor = this.#findAnchor(muscle);
    this.#label.focus(muscle ? muscleName(muscle) : null);
    this.#highlight();
    this.refreshShadows();
    this.#hoverPoint = null;
    this.#goHome(this.#side);
  }

  peel(layer: BodyLayer): void {
    if (layer === this.#layer) return;
    this.#showLayer(layer);
    this.#hovered = null;
    this.#label.hover(null, 0, 0);
    if (layer === 'deep' && this.#selected && isPeeled(this.#selected)) {
      this.#events.onPick(null);
    }
    this.#highlight();
    this.refreshShadows();
  }

  face(side: FacingSide): void {
    this.#side = side;
    if (this.#selected) this.select(null);
    else this.#goHome(side);
  }

  resetView(): void {
    if (this.#selected) this.select(null);
    else this.#goHome(this.#side);
  }

  override dispose(): void {
    this.#model.dispose();
    super.dispose();
  }

  override afterRender(): void {
    if (!this.#selected) return;
    const { x, y } = projectPoint(this.#anchor, this.rig.pose, this.lens);
    const isFacing = facingAnchor(this.#anchor, this.rig.pose);
    this.#label.track(
      { x: x * this.width, y: y * this.height },
      this.width,
      this.height,
      !this.rig.isTravelling && isFacing,
    );
  }

  protected stepScene(seconds: number): boolean {
    this.#updateHover();
    this.host.style.touchAction = touchActionFor(this.rig.goal.distance, this.#homeDistance);
    const side = facingSide(this.rig.pose.azimuth);
    if (side !== this.#side && !this.rig.isTravelling) {
      this.#side = side;
      this.#events.onFacing(side);
    }
    return this.#model.step(seconds);
  }

  protected onResize(): void {
    this.rig.setLimits(limitsFor(this.#bounds, this.#overview(0).distance));
    const home = this.#homePose(this.#side);
    this.#homeDistance = home.distance;
    if (this.#isFramed) this.rig.place(home);
  }

  protected limitElevation(elevation: number): number {
    return clamp(elevation, MIN_ELEVATION, MAX_ELEVATION);
  }

  protected override onManualMove(): void {
    this.#setFramed(false);
    this.#label.hover(null, 0, 0);
  }

  protected override onTap(x: number, y: number, isTouch: boolean): void {
    const { result, hitBody } = pickNear(
      x,
      y,
      isTouch,
      (pointX, pointY) => this.#hitAt(pointX, pointY),
      (hit) => this.#read(hit),
    );
    if (result?.muscle) {
      this.#half = result.half ?? this.#half;
      this.#side = facingSide(viewFor(result.muscle, this.#half).azimuth);
      this.#events.onPick(result.muscle === this.#selected ? null : result.muscle);
    } else if (!hitBody && this.#selected) {
      this.#events.onPick(null);
    }
  }

  protected override onHover(x: number | null, y: number | null): void {
    this.#hoverPoint = x === null || y === null ? null : { x, y };
    this.slot.invalidate();
  }

  protected override focusAt(x: number, y: number): Vector | null {
    const point = this.#hitAt(x, y)?.point;
    return point ? [point.x, point.y, point.z] : null;
  }

  #hitAt(x: number, y: number): Intersection<Object3D> | undefined {
    return this.cast(x, y, this.#model.meshes).find(
      ({ object, point }) => !this.#model.isSeenThrough(object, point),
    );
  }

  #read({ object }: Intersection<Object3D>): PartIdentity | null {
    const identity = this.#model.identityOf(object);
    return identity?.muscle ? identity : null;
  }

  #updateHover(): void {
    const point = this.#hoverPoint;
    if (this.gestures.isDragging || this.rig.isTravelling) return;
    const hit = point ? this.#hitAt(point.x, point.y) : undefined;
    const muscle = (hit && this.#read(hit)?.muscle) ?? null;
    if (point) {
      const text = muscle && muscle !== this.#selected ? muscleName(muscle) : null;
      this.#label.hover(text, point.x, point.y);
    }
    this.host.style.cursor = muscle ? 'pointer' : 'grab';
    if (muscle === this.#hovered) return;
    this.#hovered = muscle;
    if (!muscle) this.#label.hover(null, 0, 0);
    this.#highlight();
  }

  #highlight(): void {
    this.#clear();
    this.#model.highlight(
      (part) => bodyHighlight(part, this.#selected, this.#hovered, this.#layer),
      this.isCalm,
    );
    this.slot.invalidate();
  }

  #overview(azimuth: number): OrbitPose {
    const controls = Math.min(CONTROLS_HEIGHT / this.height, 0.3);
    const margins =
      this.width <= COMPACT_WIDTH
        ? { top: controls, bottom: COMPACT_BOTTOM }
        : { bottom: controls };
    return frameBox(this.#bounds, azimuth, OVERVIEW_ELEVATION, this.lens, {
      ...OVERVIEW_MARGINS,
      ...margins,
    });
  }

  #homePose(side: FacingSide): OrbitPose {
    const muscle = this.#selected;
    return muscle ? this.#focusPose(muscle) : this.#overview(FACING_AZIMUTH[side]);
  }

  #focusPose(muscle: MuscleId): OrbitPose {
    const { azimuth, elevation, halves } = viewFor(muscle, this.#half);
    const box = this.#model.muscleBox(muscle, halves) ?? this.#bounds;
    const pose = frameBox(box, azimuth, elevation, this.lens, FOCUS_MARGINS);
    return { ...pose, distance: Math.max(pose.distance, MIN_FOCUS_DISTANCE) };
  }

  #goHome(side: FacingSide): void {
    const pose = this.#homePose(side);
    this.#homeDistance = pose.distance;
    this.rig.travelTo(pose, this.isCalm ? 0 : undefined);
    this.#side = facingSide(pose.azimuth);
    this.#events.onFacing(this.#side);
    this.#setFramed(true);
    this.slot.invalidate();
  }

  #setFramed(isFramed: boolean): void {
    if (this.#isFramed === isFramed) return;
    this.#isFramed = isFramed;
    this.#events.onFramingChange(isFramed);
  }

  #clear(): void {
    if (this.#layer === 'deep') {
      this.#model.clearAround(OPEN_CLEARING);
      return;
    }
    const box = this.#selected ? this.#model.muscleBox(this.#selected, ['L']) : null;
    if (box) this.#model.clearAround(clearingAround(box));
  }

  #showLayer(layer: BodyLayer): void {
    this.#layer = layer;
    this.#events.onLayer(layer);
  }

  #findAnchor(muscle: MuscleId): Vector {
    this.#half = this.#halfFor(muscle);
    const { azimuth } = viewFor(muscle, this.#half);
    const mesh = this.#model.meshes.find((item) => {
      const identity = this.#model.identityOf(item);
      return identity?.muscle === muscle && identity.half === this.#half;
    });
    const box = this.#model.muscleBox(muscle, [this.#half]);
    const center = box ? boxCenter(box) : boxCenter(this.#bounds);
    if (!mesh) return center;
    const points = facingPoints(mesh, azimuth);
    const eye = new Vector3(...cameraPosition(this.#focusPose(muscle)));
    const { coveredBy } = MUSCLE_VIEWS[muscle];
    const solid = this.#model.meshes.filter(
      (item) => !coveredBy.includes(this.#model.identityOf(item)?.id ?? ''),
    );
    const best = points
      .slice(0, SIGHT_CHECKS)
      .find((point) => this.isInSight(eye, point, mesh, solid));
    const anchor = best ?? points[0];
    return anchor ? [anchor.x, anchor.y, anchor.z] : center;
  }

  #halfFor(muscle: MuscleId): BodyHalf {
    const point = this.#hoverPoint;
    const hit = point ? this.#hitAt(point.x, point.y) : undefined;
    const identity = hit ? this.#read(hit) : null;
    if (identity?.muscle === muscle && identity.half) return identity.half;
    const { azimuth } = this.rig.pose;
    return Math.abs(Math.sin(azimuth)) < 0.05 ? this.#half : nearestHalf(azimuth);
  }
}

function facingAnchor([x, , z]: Vector, { azimuth }: OrbitPose): boolean {
  const reach = Math.hypot(x, z - 0.08);
  if (reach < 0.03) return true;
  return (x * Math.sin(azimuth) + (z - 0.08) * Math.cos(azimuth)) / reach > -0.35;
}

function facingPoints(mesh: Mesh, azimuth: number): Vector3[] {
  const { position, normal } = mesh.geometry.attributes;
  if (!position || !normal) return [];
  const stride = Math.max(1, Math.floor(position.count / ANCHOR_SAMPLES));
  const toward = new Vector3(Math.sin(azimuth), 0, Math.cos(azimuth));
  const facing = new Vector3();
  const points: Vector3[] = [];
  for (let index = 0; index < position.count; index += stride) {
    facing.fromBufferAttribute(normal, index).transformDirection(mesh.matrixWorld);
    if (facing.dot(toward) < 0.35) continue;
    points.push(new Vector3().fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld));
  }
  const middle = points
    .reduce((total, point) => total.add(point), new Vector3())
    .divideScalar(Math.max(points.length, 1));
  return points.sort(
    (first, second) => first.distanceToSquared(middle) - second.distanceToSquared(middle),
  );
}
