import {
  type AnimationAction,
  type AnimationClip,
  AnimationMixer,
  Box3,
  Group,
  type Object3D,
} from 'three';
import type { Exercise } from '../../shared/platform/exercises';
import { type Angle, anglesFor, type CameraSide } from '../logic/exercise-angles';
import {
  type Box,
  boxAround,
  boxCenter,
  boxCorners,
  frameBox,
  framePoints,
  isCornerFree,
  projectPoint,
  trimBox,
} from '../logic/framing';
import { type ExerciseRole, exerciseRole, ROLE_HIGHLIGHTS } from '../logic/highlight';
import type { ExerciseAsset, ExerciseView as Side } from '../logic/manifest';
import { clamp, type OrbitLimits, type OrbitPose, type Vector } from '../logic/orbit';
import { advance, type Speed } from '../logic/playback';
import { BodyModel, toBox } from './body-model';
import { placeEquipment } from './equipment';
import { OrbitView } from './orbit-view';
import type { StageSlot } from './render-stage';

export type { CameraSide } from '../logic/exercise-angles';

const COMPACT_WIDTH = 520;
const SIDES_CORNER = { x: 216, y: 74 };
const MARGINS = { top: 0.035, right: 0.03, bottom: 0.045, left: 0.03 };
const SKIN = 0.02;
const EQUIPMENT_REACH = 0.12;
const POSE_SAMPLES = 12;
const MIN_ELEVATION = -0.05;
const MAX_ELEVATION = 1.1;
const CLOSEST = 0.7;

export interface ExerciseViewEvents {
  onTime: (time: number) => void;
  onSide: (side: CameraSide) => void;
}

interface Options {
  slot: StageSlot;
  host: HTMLElement;
  keyboard: HTMLElement | null;
  isCalm: boolean;
  shadowSize: number;
  isPhysical: boolean;
  source: Object3D;
  equipment: Object3D | null;
  clip: AnimationClip;
  asset: ExerciseAsset;
  exercise: Exercise;
  events: ExerciseViewEvents;
}

const limitsFor = (box: Box, farthest: number): OrbitLimits => ({
  minElevation: MIN_ELEVATION,
  maxElevation: MAX_ELEVATION,
  minDistance: CLOSEST,
  maxDistance: farthest * 1.15,
  targetRadius: 0.6,
  targetBottom: box.min[1],
  targetTop: box.max[1],
});

export class ExerciseView extends OrbitView {
  readonly #model: BodyModel;
  readonly #mixer: AnimationMixer;
  readonly #action: AnimationAction;
  readonly #root: Group;
  readonly #equipment: readonly Object3D[];
  readonly #bounds: Box;
  readonly #points: readonly Vector[];
  readonly #angles: Readonly<Record<CameraSide, Angle>>;
  readonly #duration: number;
  readonly #events: ExerciseViewEvents;
  #time = 0;
  #speed: Speed = 1;
  #isPlaying: boolean;
  #side: CameraSide;

  constructor(options: Options) {
    const { asset, exercise, clip } = options;
    const model = new BodyModel(options.source, {
      groupOf: (part) => exerciseRole(part, exercise.primary, exercise.secondary),
      isPhysical: options.isPhysical,
    });
    const root = new Group();
    const equipment = options.equipment ? placeEquipment(options.equipment, asset.equipment) : [];
    root.add(model.root, ...equipment);
    const mixer = new AnimationMixer(root);
    const action = mixer.clipAction(clip).play();
    const showAt = (time: number) => {
      action.time = time;
      mixer.update(0);
      root.updateMatrixWorld(true);
    };
    const points = Array.from({ length: POSE_SAMPLES }, (_, index) => {
      showAt((clip.duration * index) / POSE_SAMPLES);
      const outline = model.outline();
      const body = boxAround(outline);
      const reachable = equipment.flatMap((item, index) => {
        const box = toBox(new Box3().setFromObject(item, true));
        const isFixed = asset.equipment[index]?.position !== undefined;
        return boxCorners(isFixed ? box : trimBox(box, body, EQUIPMENT_REACH));
      });
      return [...outline, ...reachable];
    }).flat();
    const bounds = boxAround(points);
    const pose = frameBox(bounds, 0, 0, { fieldOfView: 0.42, aspect: 1 });
    super({ ...options, pose, limits: limitsFor(bounds, pose.distance) });
    this.#model = model;
    this.#root = root;
    this.#mixer = mixer;
    this.#action = action;
    this.#equipment = equipment;
    this.#bounds = bounds;
    this.#duration = clip.duration;
    this.#events = options.events;
    this.#angles = anglesFor(exercise.id, asset);
    this.#points = points;
    this.#side = 'free';
    this.#isPlaying = !options.isCalm;
    this.scene.add(root);
    const [x, , z] = boxCenter(bounds);
    this.ground.center(x, z);
    this.lights.cover(
      Math.max(1.25, (bounds.max[1] - bounds.min[1]) * 0.72, bounds.max[0] - x + 0.15),
      boxCenter(bounds)[1],
    );
    model.highlight((role) => ROLE_HIGHLIGHTS[role as ExerciseRole], true);
    this.seek(0);
  }

  get isPlaying(): boolean {
    return this.#isPlaying;
  }

  setPlaying(isPlaying: boolean): void {
    this.#isPlaying = isPlaying;
    this.slot.invalidate();
  }

  setSpeed(speed: Speed): void {
    this.#speed = speed;
  }

  seek(time: number): void {
    this.#time = clamp(time, 0, this.#duration);
    this.#applyTime();
    this.slot.invalidate();
  }

  look(side: Side): void {
    this.#setSide(side);
    this.rig.travelTo(this.#poseFor(side), this.isCalm ? 0 : undefined);
    this.slot.invalidate();
  }

  override dispose(): void {
    this.#mixer.stopAllAction();
    this.#mixer.uncacheRoot(this.#root);
    this.#model.dispose();
    for (const item of this.#equipment) item.removeFromParent();
    super.dispose();
  }

  protected stepScene(seconds: number): boolean {
    if (!this.#isPlaying) return false;
    this.#time = advance(this.#time, seconds, this.#speed, this.#duration);
    this.#applyTime();
    this.#events.onTime(this.#time);
    return true;
  }

  protected onResize(): void {
    const farthest = this.#poseFor('side').distance;
    this.rig.setLimits(
      limitsFor(this.#bounds, Math.max(farthest, this.#poseFor('front').distance)),
    );
    this.rig.place(this.#poseFor(this.#side));
  }

  protected limitElevation(elevation: number): number {
    return clamp(elevation, MIN_ELEVATION, MAX_ELEVATION);
  }

  protected override onManualMove(): void {
    this.#setSide('free');
  }

  #applyTime(): void {
    this.#action.time = this.#time;
    this.#mixer.update(0);
    this.refreshShadows();
  }

  #poseFor(side: CameraSide): OrbitPose {
    const { azimuth, elevation } = this.#angles[side];
    const { width, height, lens } = this;
    const frame = (top: number) =>
      framePoints(this.#points, azimuth, elevation, lens, { ...MARGINS, top }, SKIN);
    const largest = frame(MARGINS.top);
    const corner = { x: SIDES_CORNER.x / width, y: SIDES_CORNER.y / height };
    const isClear =
      width > COMPACT_WIDTH &&
      isCornerFree(
        corner,
        this.#points.map((point) => projectPoint(point, largest, lens)),
      );
    return isClear ? largest : frame(Math.min(corner.y, 0.3));
  }

  #setSide(side: CameraSide): void {
    if (this.#side === side) return;
    this.#side = side;
    this.#events.onSide(side);
  }
}
