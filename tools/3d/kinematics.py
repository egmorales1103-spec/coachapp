import json

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.spatial.transform import Rotation

import rig


def rotation(axis, degrees):
    return Rotation.from_rotvec(np.asarray(axis, dtype=float) / np.linalg.norm(axis) * np.radians(degrees))


def between(first, second):
    first, second = np.asarray(first) / np.linalg.norm(first), np.asarray(second) / np.linalg.norm(second)
    axis = np.cross(first, second)
    sine, cosine = np.linalg.norm(axis), float(first @ second)
    if sine < 1e-9:
        return Rotation.identity()
    return Rotation.from_rotvec(axis / sine * np.arctan2(sine, cosine))


def frame(primary, secondary):
    x = np.asarray(primary) / np.linalg.norm(primary)
    z = np.cross(x, secondary)
    z /= np.linalg.norm(z)
    return np.stack([x, np.cross(z, x), z], axis=1)


class Skeleton:
    def __init__(self, path):
        layout = json.loads(path.read_text(encoding='utf8'))
        self.order = layout['order']
        self.parents = layout['parents']
        self.ground = layout['ground']
        self.rest = {name: np.array(value) for name, value in layout['joints'].items()}
        self.tips = {name: np.array(value) for name, value in layout['tips'].items()}

    def offset(self, name):
        parent = self.parents[name]
        return self.rest[name] - (self.rest[parent] if parent else 0)


PATELLA_GLIDE = 0.019
AXILLA_GLIDE = np.array([0.030, 0.0, 0.004])
AXILLA_ANGLES = np.linspace(0, 180, 181)
AXILLA_TIGHTNESS = PchipInterpolator([0, 25, 95, 150, 180], [0, 0, 1, 0.85, 0.85])(AXILLA_ANGLES)
CHAINS = {
    'upperarm': ['upperarm', 'forearm', 'radius', 'hand'], 'forearm': ['forearm', 'radius', 'hand'],
    'radius': ['radius', 'hand'], 'hand': ['hand'], 'thigh': ['thigh', 'shin', 'foot', 'toes'],
    'shin': ['shin', 'foot', 'toes'], 'foot': ['foot', 'toes'], 'toes': ['toes'],
}


class Pose:
    def __init__(self, skeleton):
        self.skeleton = skeleton
        self.root = skeleton.rest['pelvis'].copy()
        self.local = {name: Rotation.identity() for name in skeleton.order}
        self.glide = {}

    def place(self, name):
        parent = self.skeleton.parents[name]
        if parent is None:
            self.world[name], self.position[name] = self.local[name], self.root
        else:
            self.world[name] = self.world[parent] * self.local[name]
            self.position[name] = self.position[parent] + self.world[parent].apply(self.offset(name))

    def solve(self):
        self.world, self.position = {}, {}
        for name in self.skeleton.order:
            self.place(name)
        return self

    def refresh(self, name):
        base, _, side = name.partition('.')
        for link in CHAINS[base]:
            self.place(f'{link}.{side}')

    def offset(self, name):
        return self.skeleton.offset(name) + self.glide.get(name, 0)

    def set_world(self, name, value):
        parent = self.skeleton.parents[name]
        self.local[name] = self.world[parent].inv() * value if parent else value
        self.refresh(name)

    def point(self, joint, rest_point):
        return self.position[joint] + self.world[joint].apply(np.asarray(rest_point) - self.skeleton.rest[joint])

    def finish_helpers(self):
        for helper, owner in rig.HELPERS.items():
            for side in ('L', 'R'):
                self.local[f'{helper}.{side}'] = Rotation.from_rotvec(self.local[f'{owner}.{side}'].as_rotvec() * 0.5)
        for side in ('L', 'R'):
            sign = 1 if side == 'R' else -1
            limb = self.world['chest'].inv().apply(self.world[f'upperarm.{side}'].apply([0, -1, 0]))
            lifted = np.degrees(np.arccos(np.clip(-limb[1], -1, 1)))
            tightness = np.interp(lifted, AXILLA_ANGLES, AXILLA_TIGHTNESS)
            tuck = AXILLA_GLIDE * [sign, 1, 1] * tightness
            self.glide[f'axilla.{side}'] = self.world[f'scapula.{side}'].inv().apply(self.world['chest'].apply(tuck))
            helper = f'knee-mid.{side}'
            turn = self.local[f'shin.{side}'].magnitude()
            inward = self.local[helper].apply([0, 0, -1])
            self.glide[helper] = inward * PATELLA_GLIDE * np.clip(turn / np.radians(120), 0, 1) ** 1.5
        return self.solve()

    def quaternions(self):
        return {name: value.as_quat() for name, value in self.local.items()}


def two_bone(pose, upper, lower, end, target, pole, side):
    skeleton = pose.skeleton
    upper, lower, end = f'{upper}.{side}', f'{lower}.{side}', f'{end}.{side}'
    start = pose.position[upper]
    a, b, c = skeleton.rest[upper], skeleton.rest[lower], skeleton.rest[end]
    first, second = np.linalg.norm(b - a), np.linalg.norm(c - b)
    reach = np.asarray(target) - start
    distance = np.linalg.norm(reach)
    limit = (first + second) * 0.9995
    if distance > limit:
        reach, distance = reach * limit / distance, limit
    direction = reach / distance
    bend = np.asarray(pole) - direction * (np.asarray(pole) @ direction)
    bend /= np.linalg.norm(bend)
    cosine = np.clip((first**2 + distance**2 - second**2) / (2 * first * distance), -1, 1)
    knee = start + direction * first * cosine + bend * first * np.sqrt(1 - cosine**2)
    return knee, start + reach
