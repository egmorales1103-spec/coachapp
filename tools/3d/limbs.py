import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation

from kinematics import between, frame, rotation, two_bone

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
ADDUCTION = 0.85
THUMB_SPREAD = 0.017
FINGER_RADIUS = {'index': 0.0085, 'middle': 0.0088, 'ring': 0.0083, 'pinky': 0.0074}
PALM_CONTACT = np.array([-0.262, 0.744, 0.1495])
ARM_HINGE = np.array([-1.0, 0.0, 0.0])
LEG_HINGE = np.array([1.0, 0.0, 0.0])


def ease(t):
    return t * t * t * (t * (6 * t - 15) + 10)


def mirrored(vector, side):
    return np.asarray(vector, dtype=float) * ([-1, 1, 1] if side == 'L' else [1, 1, 1])


def mirrored_rotation(value, side):
    if side == 'R':
        return value
    x, y, z, w = value.as_quat()
    return Rotation.from_quat([x, -y, -z, w])


class Grip:
    def __init__(self, skeleton, radius):
        self.skeleton = skeleton
        rest = skeleton.rest
        lift = np.array([0, -skeleton.ground, 0])
        self.knuckles = {name: rest[f'{name}-1.R'] for name in FINGER_RADIUS}
        across = self.knuckles['pinky'] - self.knuckles['index']
        self.axis = across / np.linalg.norm(across)
        self.palm = np.cross(self.axis, self.knuckles['middle'] - rest['hand.R'])
        self.palm /= np.linalg.norm(self.palm)
        if self.palm[2] < 0:
            self.palm = -self.palm
        self.fingers = np.cross(self.palm, self.axis)
        self.fingers *= np.sign(self.fingers @ (self.knuckles['middle'] - rest['hand.R']))
        self.center = PALM_CONTACT + lift + self.palm * (radius + 0.001)
        self.radius = radius
        self.rotations = {}
        for name, thickness in FINGER_RADIUS.items():
            self.wrap(name, thickness)
        self.wrap_thumb()

    def clearance(self, start, end):
        samples = start + np.linspace(0.25, 1, 7)[:, None] * (end - start)
        offset = samples - self.center
        offset -= np.outer(offset @ self.axis, self.axis)
        return np.linalg.norm(offset, axis=1).min()

    def wrap(self, name, thickness):
        rest, tips = self.skeleton.rest, self.skeleton.tips
        chain = [rest[f'{name}-{index}.R'] for index in (1, 2, 3)] + [tips[f'{name}-tip']]
        reach = chain[3] - chain[0]
        straight = reach - (reach @ self.axis) * self.axis * ADDUCTION
        gather = between(reach, straight)
        turn, origin = gather, chain[0]
        for index, limit in enumerate((95, 110, 75)):
            segment = chain[index + 1] - chain[index]
            chosen = 0.0
            for degrees in np.arange(0, limit + 1, 1.0):
                end = origin + (rotation(self.axis, -degrees) * turn).apply(segment)
                if self.clearance(origin, end) < self.radius + thickness and degrees > 0:
                    break
                chosen = degrees
            local = rotation(self.axis, -chosen)
            turn = local * turn
            self.rotations[f'{name}-{index + 1}'] = local * gather if index == 0 else gather.inv() * local * gather
            origin = origin + turn.apply(segment)

    def wrap_thumb(self):
        rest, tips = self.skeleton.rest, self.skeleton.tips
        chain = [rest[f'thumb-{index}.R'] for index in (1, 2, 3)] + [tips['thumb-tip']]
        target_along = (self.knuckles['index'] - self.center) @ self.axis

        def joints(values):
            turns = [Rotation.from_rotvec(values[:3])]
            turns.append(turns[0] * Rotation.from_rotvec(values[3:6]))
            turns.append(turns[1] * Rotation.from_rotvec(values[6:9]))
            points = [chain[0]]
            for index in range(3):
                points.append(points[-1] + turns[index].apply(chain[index + 1] - chain[index]))
            return points

        def error(values):
            points = joints(values)
            result = []
            for point, wanted, weight in ((points[2], 0.021, 60), (points[3], self.radius + 0.0095, 200)):
                offset = point - self.center
                along = offset @ self.axis
                radial = np.linalg.norm(offset - along * self.axis)
                result += [weight * (radial - wanted), 60 * (along - target_along + THUMB_SPREAD)]
            middle = (points[2] + points[3]) / 2 - self.center
            middle -= (middle @ self.axis) * self.axis
            result.append(120 * min(0, np.linalg.norm(middle) - self.radius - 0.0095))
            result.append(60 * ((points[3] - self.center) @ self.palm - 0.022))
            result.append(60 * min(0, (points[3] - self.center) @ self.fingers - 0.012))
            return np.concatenate([result, 0.35 * values[:3], 0.5 * values[3:6], 0.5 * values[6:9]])

        solution = least_squares(error, np.zeros(9)).x
        for index in range(3):
            self.rotations[f'thumb-{index + 1}'] = Rotation.from_rotvec(solution[index * 3:index * 3 + 3])

    def close(self, pose, side):
        for name, value in self.rotations.items():
            pose.local[f'{name}.{side}'] = mirrored_rotation(value, side)


def orient_limb(pose, upper, lower, end, middle, tip, normal, rest_normal, side):
    skeleton = pose.skeleton
    names = [f'{name}.{side}' for name in (upper, lower, end)]
    a, b, c = (skeleton.rest[name] for name in names)
    start = pose.position[names[0]]
    first = Rotation.from_matrix(frame(middle - start, normal) @ frame(b - a, rest_normal).T)
    second = Rotation.from_matrix(frame(tip - middle, normal) @ frame(c - b, rest_normal).T)
    pose.set_world(names[0], first)
    pose.set_world(names[1], second)


def place_leg(pose, side, ankle, foot_turn, pole):
    middle, tip = two_bone(pose, 'thigh', 'shin', 'foot', ankle, pole, side)
    normal = np.cross(middle - pose.position[f'thigh.{side}'], tip - middle)
    if np.linalg.norm(normal) < 1e-4:
        normal = foot_turn.apply(LEG_HINGE)
    orient_limb(pose, 'thigh', 'shin', 'foot', middle, tip, normal / np.linalg.norm(normal), LEG_HINGE, side)
    pose.set_world(f'foot.{side}', foot_turn)


def twist_about(value, axis):
    axis = np.asarray(axis) / np.linalg.norm(axis)
    x, y, z, w = value.as_quat()
    along = np.array([x, y, z]) @ axis
    length = np.hypot(along, w)
    if length < 1e-9:
        return Rotation.identity()
    return Rotation.from_quat([*(axis * along / length), w / length])


def place_arm(pose, side, hand_point, hand_turn, pole):
    skeleton = pose.skeleton
    wrist_target = hand_point
    rest_wrist = skeleton.rest[f'hand.{side}']
    middle, tip = two_bone(pose, 'upperarm', 'forearm', 'hand', wrist_target, pole, side)
    normal = np.cross(middle - pose.position[f'upperarm.{side}'], tip - middle)
    orient_limb(pose, 'upperarm', 'forearm', 'hand', middle, tip, normal / np.linalg.norm(normal), ARM_HINGE, side)
    fore = f'forearm.{side}'
    relative = pose.world[fore].inv() * hand_turn
    twist = twist_about(relative, rest_wrist - skeleton.rest[fore])
    pose.local[f'radius.{side}'] = twist
    pose.refresh(f'radius.{side}')
    for _ in range(12):
        error = wrist_target - pose.position[f'hand.{side}']
        if np.linalg.norm(error) < 1e-7:
            break
        wanted = tip + error
        tip = wanted
        middle, reached = two_bone(pose, 'upperarm', 'forearm', 'hand', tip, pole, side)
        normal = np.cross(middle - pose.position[f'upperarm.{side}'], reached - middle)
        orient_limb(pose, 'upperarm', 'forearm', 'hand', middle, reached, normal / np.linalg.norm(normal), ARM_HINGE, side)
        relative = pose.world[fore].inv() * hand_turn
        pose.local[f'radius.{side}'] = twist_about(relative, rest_wrist - skeleton.rest[fore])
        pose.refresh(f'radius.{side}')
    pose.set_world(f'hand.{side}', hand_turn)
