import argparse
import json
from pathlib import Path

import numpy as np
from scipy.optimize import brentq, least_squares
from scipy.spatial.transform import Rotation

import rig
from glb import GlbWriter, add_skeleton
from kinematics import Pose, Skeleton, between, frame, rotation, two_bone

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
FRAMES_PER_SECOND = 30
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
    pose.solve()
    correction = pose.world[fore].inv().apply(wrist_target - pose.position[f'hand.{side}'])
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
        pose.solve()
    pose.set_world(f'hand.{side}', hand_turn)
    return correction


def sample_timeline(timeline, seconds):
    clock, level = 0.0, timeline[-1]['to']
    for step in timeline:
        if seconds <= clock + step['seconds'] + 1e-9:
            progress = (seconds - clock) / step['seconds']
            return step['phase'], float(np.clip(progress, 0, 1)), level + (step['to'] - level) * ease(np.clip(progress, 0, 1))
        clock, level = clock + step['seconds'], step['to']
    return timeline[-1]['phase'], 1.0, float(timeline[-1]['to'])


def breath(timeline, seconds, duration):
    inhale = timeline[0]['seconds']
    exhale = duration - timeline[-1]['seconds'] - 0.35
    if seconds < inhale:
        return ease(seconds / inhale)
    if seconds > exhale:
        return 1 - ease((seconds - exhale) / (duration - exhale))
    return 1.0


class SquatSolver:
    def __init__(self, skeleton, parameters):
        self.skeleton, self.p = skeleton, parameters
        self.grip = Grip(skeleton, 0.0143)
        self.feet = {}
        for side, sign in (('R', -1), ('L', 1)):
            ankle = skeleton.rest[f'foot.{side}'].copy()
            toe = skeleton.rest[f'toes.{side}'] - ankle
            natural = np.degrees(np.arctan2(sign * toe[0], toe[2]))
            turn = rotation(Y, sign * (parameters['toeOut'] - natural))
            ankle[0] = sign * parameters['stanceWidth'] / 2
            ankle[2] = 0.0
            forward = rotation(Y, sign * parameters['toeOut']).apply(Z)
            self.feet[side] = (ankle, turn, forward)
        ankle, _, forward = self.feet['R']
        self.midfoot = float((ankle + forward * 0.048)[2])

    def body(self, depth, air):
        p, skeleton = self.p, self.skeleton
        pose = Pose(skeleton)
        lean = p['standingLean'] + (p['bottomLean'] - p['standingLean']) * depth**0.85
        pose.local['pelvis'] = rotation(X, lean)
        pose.local['spine-lower'] = rotation(X, -p['lumbarExtension'] * 0.6 * depth)
        pose.local['spine-middle'] = rotation(X, -p['lumbarExtension'] * 0.4 * depth)
        pose.local['spine-upper'] = rotation(X, -p['thoracicExtension'] * 0.5 - 0.7 * air)
        pose.local['chest'] = rotation(X, -p['thoracicExtension'] * 0.5 - 1.0 * air)
        neck = lean * 0.62 - 6
        pose.local['neck'] = rotation(X, -neck * 0.35)
        pose.local['neck-upper'] = rotation(X, -neck * 0.35)
        pose.local['head'] = rotation(X, -neck * 0.30)
        for side, sign in (('R', -1), ('L', 1)):
            pose.local[f'clavicle.{side}'] = rotation(Y, sign * 11) * rotation(Z, sign * (3 + 1.2 * air))
            pose.local[f'scapula.{side}'] = rotation(Y, sign * 7) * rotation(Z, -sign * 2)
        seat = np.array(p['barSeat']) + [0, -skeleton.ground, 0]
        pose.root = np.zeros(3)
        pose.solve()
        advance = self.midfoot - pose.point('chest', seat)[2]
        standing = self.standing_height(advance)
        pose.root = np.array([0.0, standing + (p['bottomHipHeight'] - standing) * depth, advance])
        pose.solve()
        return pose, seat

    def standing_height(self, advance):
        skeleton = self.skeleton
        thigh = np.linalg.norm(skeleton.rest['shin.R'] - skeleton.rest['thigh.R'])
        shin = np.linalg.norm(skeleton.rest['foot.R'] - skeleton.rest['shin.R'])
        bend = np.radians(self.p['standingFlexion'])
        length = np.sqrt(thigh**2 + shin**2 + 2 * thigh * shin * np.cos(bend))
        ankle = self.feet['R'][0]
        side = abs(ankle[0]) - abs(skeleton.rest['thigh.R'][0])
        return float(ankle[1] + np.sqrt(length**2 - side**2 - (advance - ankle[2]) ** 2))

    def solve(self, depth, air):
        pose, seat = self.body(depth, air)
        for side in ('R', 'L'):
            ankle, turn, forward = self.feet[side]
            place_leg(pose, side, ankle, turn, forward)
        bar = pose.point('chest', seat)
        bar_turn = rotation(X, 0)
        sign_axis = {'R': 1, 'L': -1}
        for side in ('R', 'L'):
            sign = -1 if side == 'R' else 1
            self.grip.close(pose, side)
            rest_axis = mirrored(self.grip.axis, side) * sign_axis[side]
            rest_palm = mirrored(self.grip.palm, side)
            tilt = rotation(X, self.p.get('handTilt', 18))
            wanted_axis = np.array([1.0, 0, 0]) * -1
            wanted_palm = tilt.apply(Z)
            if side == 'R':
                source = frame(rest_axis, rest_palm)
                target = frame(wanted_axis, wanted_palm)
            else:
                source = frame(-rest_axis, rest_palm)
                target = frame(-wanted_axis, wanted_palm)
            hand_turn = Rotation.from_matrix(target @ source.T)
            contact = bar + np.array([sign * self.p['gripWidth'] / 2, 0, 0])
            center = mirrored(self.grip.center, side)
            wrist = contact + hand_turn.apply(self.skeleton.rest[f'hand.{side}'] - center)
            pole = pose.world['chest'].apply([sign * 0.35, -1.0, -0.25])
            place_arm(pose, side, wrist, hand_turn, pole)
        pose.finish_helpers()
        return pose, {'barbell': (bar, bar_turn)}


SOLVERS = {'squat': SquatSolver}


def bake(skeleton, exercise):
    timeline = exercise['timeline']
    duration = sum(step['seconds'] for step in timeline)
    count = int(round(duration * FRAMES_PER_SECOND))
    times = np.linspace(0, duration, count + 1)
    solver = SOLVERS[exercise['solver']](skeleton, exercise['parameters'])
    poses, props = [], []
    for seconds in times:
        _, _, level = sample_timeline(timeline, seconds)
        pose, equipment = solver.solve(level, breath(timeline, seconds, duration))
        poses.append(pose)
        props.append(equipment)
    return times, poses, props


def continuous(quaternions):
    quaternions = np.array(quaternions)
    for index in range(1, len(quaternions)):
        if quaternions[index] @ quaternions[index - 1] < 0:
            quaternions[index] *= -1
    return quaternions


def export(skeleton, exercise, times, poses, props, path):
    writer = GlbWriter()
    indices = add_skeleton(writer, skeleton.rest, skeleton.order, lambda name: skeleton.parents[name])
    writer.document['scenes'][0]['nodes'].append(indices['pelvis'])
    for name in props[0]:
        indices[name] = writer.add('nodes', {'name': name})
        writer.document['scenes'][0]['nodes'].append(indices[name])
    clock = writer.accessor(times.astype(np.float32), bounds=True)
    edges = writer.accessor(times[[0, -1]].astype(np.float32), bounds=True)
    samplers, channels = [], []

    def track(node, path_name, values, tolerance):
        values = np.array(values)
        still = np.abs(values - values[0]).max() < tolerance
        if still:
            values = values[[0, -1]]
            values[1] = values[0]
        samplers.append({'input': edges if still else clock, 'output': writer.accessor(values.astype(np.float32)),
                         'interpolation': 'LINEAR'})
        channels.append({'sampler': len(samplers) - 1, 'target': {'node': indices[node], 'path': path_name}})

    track('pelvis', 'translation', [pose.root for pose in poses], 1e-6)
    for name in poses[0].glide:
        track(name, 'translation', [pose.offset(name) for pose in poses], 1e-6)
    for name in skeleton.order:
        track(name, 'rotation', continuous([pose.local[name].as_quat() for pose in poses]), 1e-6)
    for name in props[0]:
        track(name, 'translation', [frame_props[name][0] for frame_props in props], 1e-6)
        track(name, 'rotation', continuous([frame_props[name][1].as_quat() for frame_props in props]), 1e-6)
    writer.add('animations', {'name': exercise['id'], 'samplers': samplers, 'channels': channels})
    writer.save(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('build', type=Path)
    parser.add_argument('exercises', type=Path, nargs='+')
    arguments = parser.parse_args()
    skeleton = Skeleton(arguments.build / 'skeleton.json')
    for path in arguments.exercises:
        exercise = json.loads(path.read_text(encoding='utf8'))
        times, poses, props = bake(skeleton, exercise)
        output = arguments.build / 'exercises' / f"{exercise['id']}.glb"
        export(skeleton, exercise, times, poses, props, output)
        print(exercise['id'], round(float(times[-1]), 3), len(times), output.stat().st_size)


if __name__ == '__main__':
    main()
