import numpy as np
from scipy.interpolate import CubicSpline
from scipy.spatial.transform import Rotation

from kinematics import Pose, frame, rotation
from limbs import (ARM_HINGE, X, Y, Z, Grip, mirrored, mirrored_rotation, orient_limb, place_arm, place_leg)
from surface import HEAD, LEGS, TRUNK
from tempo import ease

SIDES = (('R', -1), ('L', 1))
BAR_RADIUS = 0.0143
HANDLE_RADIUS = 0.0160
BENCH_TOP = 0.430
MAT_TOP = 0.012
SEGMENTS = [('neck', 'head', 1.1, 0.0694), ('pelvis', 'neck', 0.5, 0.4346)] + [
    (f'{start}.{side}', f'{end}.{side}', at, mass) for side in 'LR' for start, end, at, mass in (
        ('upperarm', 'forearm', 0.577, 0.0271), ('forearm', 'hand', 0.457, 0.0162), ('hand', 'hand', 0, 0.0061),
        ('thigh', 'shin', 0.41, 0.1416), ('shin', 'foot', 0.446, 0.0433), ('foot', 'toes', 0.44, 0.0137))]


def unit(vector):
    return np.asarray(vector, dtype=float) / np.linalg.norm(vector)


def blend(low, high, amount):
    return low + (high - low) * amount


def mass_center(pose, loads):
    total, center = 0.0, np.zeros(3)
    for start, end, at, mass in SEGMENTS:
        center += mass * (pose.position[start] + at * (pose.position[end] - pose.position[start]))
        total += mass
    for point, mass in loads:
        center += mass * np.asarray(point)
        total += mass
    return center / total


class Solver:
    def __init__(self, skeleton, surface, parameters):
        self.skeleton, self.surface, self.p = skeleton, surface, parameters
        self.lift = np.array([0, -skeleton.ground, 0])
        self.bar_grip = Grip(skeleton, BAR_RADIUS)
        self.handle_grip = Grip(skeleton, HANDLE_RADIUS)
        rest = skeleton.rest
        self.thigh = np.linalg.norm(rest['shin.R'] - rest['thigh.R'])
        self.shin = np.linalg.norm(rest['foot.R'] - rest['shin.R'])
        self.upper = np.linalg.norm(rest['forearm.R'] - rest['upperarm.R'])
        self.prepare()

    def prepare(self):
        return None

    def leg_length(self, bend):
        return np.sqrt(self.thigh**2 + self.shin**2 + 2 * self.thigh * self.shin * np.cos(np.radians(bend)))

    def trunk(self, pitch, curl=(0, 0, 0, 0), neck=0.0):
        pose = Pose(self.skeleton)
        pose.root = np.zeros(3)
        pose.local['pelvis'] = rotation(X, pitch)
        for name, value in zip(('spine-lower', 'spine-middle', 'spine-upper', 'chest'), curl):
            pose.local[name] = rotation(X, value)
        for name, share in (('neck', 0.35), ('neck-upper', 0.35), ('head', 0.30)):
            pose.local[name] = rotation(X, neck * share)
        return pose.solve()

    def shoulders(self, pose, retraction=0.0, elevation=0.0, tilt=0.0):
        for side, sign in SIDES:
            pose.local[f'clavicle.{side}'] = rotation(Y, sign * retraction * 0.6) * rotation(Z, sign * elevation)
            pose.local[f'scapula.{side}'] = rotation(Y, sign * retraction * 0.4) * rotation(Z, sign * tilt)
        pose.solve()

    def rhythm(self, pose, side, upper, retraction=0.0):
        sign = -1 if side == 'R' else 1
        local = pose.world['chest'].inv().apply(unit(np.asarray(upper) * [sign, 1, 1]))
        lifted = np.degrees(np.arccos(np.clip(-local[1], -1, 1)))
        share = 14 * np.log1p(np.exp((lifted - 38) / 14)) * 0.40
        frontal = 1 - 0.6 * np.clip(local[2] / max(np.hypot(local[0], local[2]), 1e-6), 0, 1)
        back = retraction + 0.10 * lifted * frontal
        pose.local[f'clavicle.{side}'] = rotation(Y, sign * back * 0.8) * rotation(Z, sign * share * 0.34)
        pose.local[f'scapula.{side}'] = (rotation(Y, sign * back * 0.2) * rotation(X, -0.14 * share)
                                         * rotation(Z, sign * share * 0.66))
        pose.solve()

    def flat_foot(self, side, toe_out, width, forward=0.0):
        rest, sign = self.skeleton.rest, -1 if side == 'R' else 1
        ankle = rest[f'foot.{side}'].copy()
        toe = rest[f'toes.{side}'] - ankle
        natural = np.degrees(np.arctan2(sign * toe[0], toe[2]))
        ankle[0], ankle[2] = sign * width / 2, forward
        return ankle, rotation(Y, sign * (toe_out - natural)), rotation(Y, sign * toe_out).apply(Z)

    def plant(self, pose, feet, knee_out=0.0, knee_up=0.0):
        for side, sign in SIDES:
            ankle, turn, forward = feet[side]
            place_leg(pose, side, ankle, turn, forward * (1 - knee_up) + np.array([sign * knee_out, knee_up, 0]))

    def toe_foot(self, side, toe_out, ball, pitch):
        rest, sign = self.skeleton.rest, -1 if side == 'R' else 1
        toe = rest[f'toes.{side}'] - rest[f'foot.{side}']
        natural = np.degrees(np.arctan2(sign * toe[0], toe[2]))
        flat = rotation(Y, sign * (toe_out - natural))
        hinge = rotation(Y, sign * toe_out).apply(X)
        turn = rotation(hinge, pitch) * flat
        return np.asarray(ball) - turn.apply(toe), turn, rotation(Y, sign * toe_out).apply(Z), flat

    def hold(self, pose, side, grip, contact, along, reach, pole, extension=12.0, settle=4):
        rest = self.skeleton.rest
        contact, along, pole = (mirrored(value, side) for value in (contact, along, pole))
        source = frame(grip.axis, grip.palm)
        center = grip.center - rest['hand.R']
        for _ in range(settle):
            fingers = unit(reach - along * (reach @ along))
            palm = np.cross(fingers, along)
            tilt = np.radians(extension)
            fingers, palm = np.cos(tilt) * fingers - np.sin(tilt) * palm, np.cos(tilt) * palm + np.sin(tilt) * fingers
            turn = Rotation.from_matrix(frame(along, palm) @ source.T)
            wrist = contact - turn.apply(center)
            place_arm(pose, side, mirrored(wrist, side), mirrored_rotation(turn, side), mirrored(pole, side))
            elbow = mirrored(pose.position[f'forearm.{side}'], side)
            reach = wrist - elbow
        grip.close(pose, side)
        palm = turn.apply(grip.palm)
        return rotation(X, np.degrees(np.arctan2(palm[2], palm[1])))

    def carry(self, pose, side, upper, forward, flexion, twist, wrist=0.0):
        sign = -1 if side == 'R' else 1
        rest = self.skeleton.rest
        shoulder = pose.position[f'upperarm.{side}']
        upper = unit(np.asarray(upper) * [sign, 1, 1])
        forward = np.asarray(forward, dtype=float) * [sign, 1, 1]
        forward = unit(forward - upper * (forward @ upper))
        angle = np.radians(flexion)
        middle = shoulder + upper * self.upper
        lower = np.cos(angle) * upper + np.sin(angle) * forward
        length = np.linalg.norm(rest[f'hand.{side}'] - rest[f'forearm.{side}'])
        normal = unit(np.cross(upper, forward))
        orient_limb(pose, 'upperarm', 'forearm', 'hand', middle, middle + lower * length, normal, ARM_HINGE, side)
        shaft = rest[f'hand.{side}'] - rest[f'forearm.{side}']
        pose.local[f'radius.{side}'] = rotation(shaft, sign * twist)
        pose.local[f'hand.{side}'] = rotation(X, wrist)
        self.handle_grip.close(pose, side)
        pose.solve()
        return self.dumbbell(pose, side)

    def dumbbell(self, pose, side):
        center = mirrored(self.handle_grip.center, side)
        axis = mirrored(self.handle_grip.axis, side) * (1 if side == 'R' else -1)
        palm = mirrored(self.handle_grip.palm, side)
        turn = pose.world[f'hand.{side}'] * Rotation.from_matrix(frame(axis, palm))
        return pose.point(f'hand.{side}', center), turn

    def shift(self, pose, offset):
        pose.root = pose.root + np.asarray(offset, dtype=float)
        pose.solve()

    def balance(self, build, target, start=0.0):
        place, slope, previous = getattr(self, 'settled', start), 1.0, None
        for _ in range(20):
            pose, props, loads = build(place)
            error = target - mass_center(pose, loads)[2]
            if abs(error) < 1e-7:
                break
            if previous and abs(place - previous[0]) > 1e-12:
                slope = np.clip((previous[1] - error) / (place - previous[0]), 0.3, 2.0)
            previous = place, error
            place += error / slope
        self.settled = place
        return pose.finish_helpers(), props

    def rest_on(self, pose, owners, height, window):
        points = self.surface.posed(pose, owners)
        near = (points[:, 2] > window[0]) & (points[:, 2] < window[1])
        return height - points[near, 1].min()

    def head_rest(self, build, height, low, high):
        for _ in range(18):
            middle = (low + high) / 2
            lowest = self.surface.posed(build(middle), HEAD)[:, 1].min()
            low, high = (middle, high) if lowest < height else (low, middle)
        return middle


class Squat(Solver):
    def prepare(self):
        skeleton, parameters = self.skeleton, self.p
        self.grip = self.bar_grip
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

    def solve(self, moment):
        pose, seat = self.body(moment.level, moment.air)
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


class Hinge(Solver):
    def prepare(self):
        self.stand()
        levels, places = np.linspace(0, 1, 9), np.zeros(9)
        self.margin = lambda level: 0.0
        for _ in range(7):
            gaps = np.array([self.clearance(*self.figure(level, 0, 0)) for level in levels])
            places = self.settle(levels, places + 0.53 * gaps)
            self.margin = CubicSpline(levels, places)

    def settle(self, levels, places):
        return places

    def stand(self):
        p = self.p
        self.feet = {side: self.flat_foot(side, p['toeOut'], p['stanceWidth']) for side, _ in SIDES}
        ankle, _, forward = self.feet['R']
        self.midfoot = float((ankle + forward * 0.048)[2])

    def body(self, place, level, air, sway):
        p = self.p
        pitch = blend(p['topPitch'], p['bottomPitch'], level) + sway
        bend = blend(p['topKnee'], p['bottomKnee'], level)
        pose = self.trunk(pitch, (-2, -1, -1 - 0.6 * air, -1 - 0.9 * air), -pitch * p['gaze'] + 3)
        ankle = self.feet['R'][0]
        side = abs(ankle[0]) - abs(self.skeleton.rest['thigh.R'][0])
        height = ankle[1] + np.sqrt(self.leg_length(bend)**2 - side**2 - (place - ankle[2])**2)
        pose.root = np.array([0, height, place])
        self.shoulders(pose.solve(), p['retraction'], p.get('elevation', -1) + 0.8 * air)
        self.plant(pose, self.feet)
        return pose

    def clearance(self, pose, props):
        bar = props['barbell'][0]
        points = self.surface.posed(pose, LEGS)
        near = (np.abs(points[:, 1] - bar[1]) < 0.045) & (np.abs(points[:, 0]) < 0.3)
        return float(points[near, 2].max() + BAR_RADIUS + 0.004 - bar[2])

    def figure(self, level, air, speed):
        p = self.p
        limit = p['armReach']

        def build(place):
            pose = self.body(place, level, air, -0.6 * speed)
            shoulder = pose.position['upperarm.R']
            depth = blend(p['barTop'], p['barBottom'], level) + float(self.margin(level))
            half = p['gripWidth'] / 2
            drop = np.sqrt(limit**2 - (half - abs(shoulder[0]))**2 - (depth - shoulder[2])**2)
            bar = np.array([0, shoulder[1] - drop, depth])
            for side, sign in SIDES:
                contact = bar + [sign * half, 0, 0]
                roll = self.hold(pose, side, self.bar_grip, contact, np.array([sign, 0, 0.0]),
                          contact - pose.position[f'upperarm.{side}'], np.array([sign * 0.35, 0, -1.0]), 2)
            return pose, {'barbell': (bar, roll)}, [(bar, p['load'])]

        return self.balance(build, self.midfoot)

    def solve(self, moment):
        return self.figure(moment.level, moment.air, moment.speed)


class Row(Hinge):
    def settle(self, levels, places):
        return places[-1] * levels

    def figure(self, level, air, speed):
        p = self.p

        def build(place):
            pose = self.body(place, 1.0, air, -p['rise'] * level)
            self.shoulders(pose, blend(p['reach'], p['squeeze'], level), 0.6 * air, blend(4, -3, level))
            shoulder = pose.position['upperarm.R']
            half = p['gripWidth'] / 2
            hang = np.array([0, shoulder[1] - np.sqrt(p['armReach']**2 - (half - abs(shoulder[0]))**2 - 0.0025),
                             shoulder[2] + 0.02])
            belly = pose.point('spine-lower', np.array(p['touch']) + self.lift)
            bar = blend(hang, belly * [0, 1, 1], level)
            bar[2] += float(self.margin(level))
            for side, sign in SIDES:
                contact = bar + [sign * half, 0, 0]
                roll = self.hold(pose, side, self.bar_grip, contact, np.array([sign, 0, 0.0]),
                          contact - pose.position[f'upperarm.{side}'], np.array([sign * 0.55, 0.5, -0.8]), 4)
            return pose, {'barbell': (bar, roll)}, [(bar, p['load'])]

        return self.balance(build, self.midfoot)


class CalfRaise(Solver):
    def prepare(self):
        self.balls = {}
        for side, sign in SIDES:
            ankle, turn, forward = self.flat_foot(side, self.p['toeOut'], self.p['stanceWidth'])
            offset = self.skeleton.rest[f'toes.{side}'] - self.skeleton.rest[f'foot.{side}']
            self.balls[side] = ankle + turn.apply(offset)

    def solve(self, moment):
        p, level = self.p, moment.level
        pitch = p['heelLift'] * level
        feet = {side: self.toe_foot(side, p['toeOut'], self.balls[side], pitch) for side, _ in SIDES}
        ball = self.balls['R'][2]
        target = blend(ball - 0.055, ball + 0.004, 1 - (1 - level)**2)

        def build(place):
            pose = self.trunk(1.5 + 1.0 * level, (-1, 0, -0.5 * moment.air, -0.7 * moment.air), 0)
            ankle = feet['R'][0]
            side = abs(ankle[0]) - abs(self.skeleton.rest['thigh.R'][0])
            pose.root = np.array([0, ankle[1] + np.sqrt(self.leg_length(p['knee'])**2 - side**2 - (place - ankle[2])**2), place])
            self.shoulders(pose.solve(), 3, 0.8 * moment.air - 1)
            for side, _ in SIDES:
                ankle, turn, forward, flat = feet[side]
                place_leg(pose, side, ankle, turn, forward)
                pose.set_world(f'toes.{side}', flat)
            swing = 0.012 * np.sin(moment.turn)
            props = {f'dumbbell.{side}': self.carry(pose, side, (p['armOut'], -1, 0.02 + swing), (0, 0, 1), 9, p['twist'])
                     for side, _ in SIDES}
            return pose, props, [(value[0], p['load'] / 2) for value in props.values()]

        return self.balance(build, target, ball)


class Lunge(Solver):
    def solve(self, moment):
        p, level = self.p, moment.level
        front = self.flat_foot('R', 4, p['stanceWidth'], p['frontFoot'])
        ball = np.array([p['stanceWidth'] / 2, self.skeleton.rest['toes.L'][1], p['backBall']])
        pitch = blend(*p['backPitch'], level)
        ankle, turn, forward, flat = self.toe_foot('L', 2, ball, pitch)
        height = blend(p['topHip'], p['bottomHip'], level)
        pose = self.trunk(blend(4, 9, level) - 0.5 * moment.speed, (-1, -1, -0.5 * moment.air, -0.8 * moment.air),
                          -blend(2, 6, level))
        pose.root = np.array([0, height, blend(p['topPlace'], p['bottomPlace'], level)])
        self.shoulders(pose.solve(), 3, 0.8 * moment.air - 1)
        place_leg(pose, 'R', front[0], front[1], front[2] + [0.02, 0, 0])
        place_leg(pose, 'L', ankle, turn, forward + [0, -0.4, 0])
        pose.set_world('toes.L', flat)
        swing = 0.02 * moment.speed
        props = {f'dumbbell.{side}': self.carry(pose, side, (p['armOut'], -1, 0.02 + swing), (0, 0, 1), 9, p['twist'])
                 for side, _ in SIDES}
        return pose.finish_helpers(), props


class Curl(Solver):
    def prepare(self):
        self.feet = {side: self.flat_foot(side, 10, self.p['stanceWidth']) for side, _ in SIDES}
        ankle, _, forward = self.feet['R']
        self.midfoot = float((ankle + forward * 0.048)[2])

    def solve(self, moment):
        p, level = self.p, moment.level

        def build(place):
            pose = self.trunk(2.0 - 0.7 * moment.speed, (-1, -0.5, -0.6 * moment.air, -0.9 * moment.air), 1)
            ankle = self.feet['R'][0]
            side = abs(ankle[0]) - abs(self.skeleton.rest['thigh.R'][0])
            pose.root = np.array([0, ankle[1] + np.sqrt(self.leg_length(9)**2 - side**2 - (place - ankle[2])**2), place])
            self.shoulders(pose.solve(), 6, 0.8 * moment.air - 1)
            self.plant(pose, self.feet)
            twist = blend(*p['twist'], ease(min(1.0, level * 1.4)))
            upper = (blend(*p['armOut'], level), -1, blend(*p['armForward'], level))
            forward = (blend(*p['aim'], level), 0, 1)
            props = {f'dumbbell.{side}': self.carry(pose, side, upper, forward, blend(*p['elbow'], level), twist, -4)
                     for side, _ in SIDES}
            return pose, props, [(value[0], p['load'] / 2) for value in props.values()]

        return self.balance(build, self.midfoot)


class Supine(Solver):
    def lie(self, air, seat, neck=None):
        p = self.p
        neck = blend(*self.necks, air) if neck is None else neck
        pose = self.trunk(-90 + p['pelvisTilt'], (-p['arch'] * 0.5, -p['arch'] * 0.3, 0.3 * p['arch'] - 0.5 * air,
                                                  0.5 * p['arch'] - 0.6 * air), neck)
        pose.root = np.array([0, seat, p['hipPlace']])
        self.shoulders(pose.solve(), p['retraction'], p['elevation'])
        return pose

    def prepare(self):
        p = self.p
        self.feet = {side: self.flat_foot(side, p['toeOut'], p['feetWidth'], p['feetPlace']) for side, _ in SIDES}
        self.seat = 0.0
        pose = self.lie(0, 0.5, 0)
        self.seat = 0.5 + self.rest_on(pose, TRUNK, BENCH_TOP - 0.002, (-0.6, 0.6))
        self.necks = [self.head_rest(lambda neck: self.lie(air, self.seat, neck), BENCH_TOP - 0.001, -40, 30)
                      for air in (0, 1)]

    def press(self, pose, bar, pole, extension, reach):
        half = self.p['gripWidth'] / 2
        for side, sign in SIDES:
            roll = self.hold(pose, side, self.bar_grip, bar + [sign * half, 0, 0], np.array([sign, 0, 0.0]),
                      np.asarray(reach, dtype=float), np.asarray(pole) * [sign, 1, 1], extension)
        return roll


class BenchPress(Supine):
    def prepare(self):
        super().prepare()
        pose = self.lie(0.6, self.seat)
        touch = pose.point('chest', np.array(self.p['touch']) + self.lift)
        points = self.surface.posed(pose, TRUNK)
        near = np.abs(points[:, 2] - touch[2]) < BAR_RADIUS + 0.006
        self.touch = np.array([0, points[near, 1].max() + BAR_RADIUS - 0.002, touch[2]])

    def solve(self, moment):
        p, level = self.p, moment.level
        pose = self.lie(moment.air, self.seat)
        self.plant(pose, self.feet, 0.18, 0.8)
        shoulder = pose.position['upperarm.R'] * [0, 1, 1]
        half = p['gripWidth'] / 2
        lock = shoulder + [0, np.sqrt(p['armReach']**2 - (half - 0.162)**2), p['lockPlace']]
        bar = blend(lock, self.touch, level)
        bar[2] += p['arc'] * np.sin(np.pi * level)
        roll = self.press(pose, bar, (0.9, -0.55, 0.75), 14, (0, 1, 0))
        return pose.finish_helpers(), {'barbell': (bar, roll)}


class SkullCrusher(Supine):
    def solve(self, moment):
        p, level = self.p, moment.level
        pose = self.lie(moment.air, self.seat)
        self.plant(pose, self.feet, 0.18, 0.8)
        shoulder = pose.position['upperarm.R']
        lean = np.radians(blend(*p['armLean'], level))
        half = p['gripWidth'] / 2
        elbow = shoulder * [0, 1, 1] + self.upper * 0.985 * np.array([0, np.cos(lean), -np.sin(lean)])
        angle = lean + np.radians(blend(*p['elbow'], level))
        bar = elbow + p['foreReach'] * np.array([0, np.cos(angle), -np.sin(angle)])
        roll = self.press(pose, bar, (0.12, 1.0, 0.35), 8, bar - elbow)
        return pose.finish_helpers(), {'barbell': (bar, roll)}


class HipThrust(Solver):
    def prepare(self):
        p = self.p
        self.feet = {side: self.flat_foot(side, p['toeOut'], p['stanceWidth'], p['feetPlace']) for side, _ in SIDES}
        self.edge = np.array([0, BENCH_TOP - 0.028, 0.145 - 0.028])
        back = self.trunk(0)
        self.shift(back, self.skeleton.rest['pelvis'])
        points = self.surface.posed(back, TRUNK)
        near = (np.abs(points[:, 1] - p['backHeight']) < 0.02) & (np.abs(points[:, 0]) < 0.12)
        self.back = np.array([0, p['backHeight'], points[near, 2].min()])

    def solve(self, moment):
        p, level = self.p, moment.level
        pitch = blend(*p['pitch'], level)
        curl = blend(0, p['tuck'], level)
        pose = self.trunk(pitch - curl, (curl * 0.6, curl * 0.4, -0.4 * moment.air, -0.5 * moment.air),
                          blend(*p['neck'], level))
        chest = pose.world['chest']
        outward = chest.apply([0, 0, -1])
        anchor = self.edge - outward * 0.0285
        self.shift(pose, (anchor - pose.point('chest', self.back)) * [0, 1, 1])
        self.shoulders(pose, 2, 2)
        self.plant(pose, self.feet, 0.12, 0.8)
        bar = pose.point('pelvis', np.array(p['barSeat']) + self.lift)
        half = p['gripWidth'] / 2
        for side, sign in SIDES:
            contact = bar + [sign * half, 0, 0]
            roll = self.hold(pose, side, self.bar_grip, contact, np.array([sign, 0, 0.0]),
                      contact - pose.position[f'upperarm.{side}'], np.array([sign * 0.8, -0.5, -0.4]), 6)
        return pose.finish_helpers(), {'barbell': (bar, roll)}


class Crunch(Solver):
    def prepare(self):
        p = self.p
        self.feet = {side: self.flat_foot(side, 6, p['feetWidth'], p['feetPlace']) for side, _ in SIDES}
        for ankle, _, _ in self.feet.values():
            ankle[1] += MAT_TOP
        self.seat = self.rest_on(self.shape(0, 0, 0), TRUNK, MAT_TOP - 0.002, (-2, 2))
        self.necks = [self.head_rest(lambda neck: self.place(self.shape(0, air, neck)), MAT_TOP - 0.001, -40, 30)
                      for air in (0, 1)]

    def shape(self, level, air, neck):
        p = self.p
        curl = [value * level for value in p['curl']]
        pose = self.trunk(p['lay'] - 90 - p['tilt'] * level, (curl[0], curl[1], curl[2] - 0.5 * air, curl[3] - 0.6 * air), neck)
        self.shoulders(pose, blend(*p['protraction'], level), 0)
        return pose

    def place(self, pose):
        self.shift(pose, [0, self.seat, self.p['hipPlace']])
        return pose

    def solve(self, moment):
        p, level = self.p, moment.level
        pose = self.place(self.shape(level, moment.air, blend(blend(*self.necks, moment.air), p['nod'], level)))
        self.plant(pose, self.feet, 0.05, 0.9)
        for side, _ in SIDES:
            self.stretch(pose, side, blend(np.array(p['armStart']), np.array(p['armEnd']), level), p['elbow'], p['twist'])
        return pose.finish_helpers(), {}

    def stretch(self, pose, side, upper, elbow, twist):
        self.carry(pose, side, upper, (0, 1, 0), elbow, twist)
        for finger in ('index', 'middle', 'ring', 'pinky', 'thumb'):
            for index in (1, 2, 3):
                name = f'{finger}-{index}.{side}'
                if name in pose.local:
                    pose.local[name] = Rotation.identity()
        pose.solve()


class PushUp(Solver):
    def prepare(self):
        p = self.p
        rest = self.skeleton.rest
        self.straight = {}
        fingers, palm = self.bar_grip.fingers, self.bar_grip.palm
        for name in ('index', 'middle', 'ring', 'pinky'):
            chain = [rest[f'{name}-{index}.R'] for index in (1, 2, 3)] + [self.skeleton.tips[f'{name}-tip']]
            parent = Rotation.identity()
            for index in range(3):
                segment = unit(chain[index + 1] - chain[index])
                flat = unit(segment - palm * (segment @ palm) + palm * p['droop'][index])
                axis = np.cross(segment, flat)
                world = Rotation.from_rotvec(unit(axis) * np.arcsin(np.linalg.norm(axis)))
                self.straight[f'{name}-{index + 1}'] = parent.inv() * world
                parent = world
        self.palm = self.bar_grip.center - palm * (BAR_RADIUS + 0.001)
        self.hands = None
        top = self.plank(0)
        self.hands = {side: np.array([sign * p['handWidth'] / 2, p['palmHeight'], top.position[f'upperarm.{side}'][2] + p['handPlace']])
                      for side, sign in SIDES}

    def plank(self, level, air=0.0):
        p = self.p
        pose = self.trunk(90, (-1.5, -1, -1 - 0.4 * air, -1 - 0.5 * air), p['neck'])
        self.shoulders(pose, blend(*p['retraction'], level), blend(-1, 1, level))
        rest = self.skeleton.rest
        for side, sign in SIDES:
            pose.local[f'thigh.{side}'] = rotation(X, -1) * rotation(Z, sign * -1.5)
            pose.local[f'shin.{side}'] = rotation(X, 2)
            pose.local[f'foot.{side}'] = rotation(X, p['ankle'])
        pose.solve()
        ball = pose.position['toes.R']
        spin = rotation(X, -blend(*p['angle'], level))
        pose.root = spin.apply(pose.root - ball * [0, 1, 1]) + [0, rest['toes.R'][1] + p['ballLift'], 0]
        pose.local['pelvis'] = spin * pose.local['pelvis']
        pose.solve()
        for side, _ in SIDES:
            pose.set_world(f'toes.{side}', rotation(X, 0))
        return pose

    def solve(self, moment):
        p = self.p
        pose = self.plank(moment.level, moment.air)
        for side, sign in SIDES:
            along = np.array([sign * 1.0, 0, 0]) * [1, 1, 1]
            source = frame(self.bar_grip.axis, self.bar_grip.palm)
            aim = rotation(Y, -p['handTurn'])
            turn = aim * Rotation.from_matrix(frame([-1, 0, 0], [0, -1, 0]) @ source.T)
            wrist = mirrored(self.hands[side], side) - turn.apply(self.palm - self.skeleton.rest['hand.R'])
            pole = np.array([-0.8, 0.3, -0.9])
            place_arm(pose, side, mirrored(wrist, side), mirrored_rotation(turn, side), mirrored(pole, side))
            for name, value in self.straight.items():
                pose.local[f'{name}.{side}'] = mirrored_rotation(value, side)
        return pose.finish_helpers(), {}


class Standing(Curl):
    def stand(self, place, air, speed):
        p = self.p
        pose = self.trunk(1.6 - p.get('sway', 0.4) * speed, (-1, -0.5, -0.6 * air, -0.9 * air), 1)
        ankle = self.feet['R'][0]
        side = abs(ankle[0]) - abs(self.skeleton.rest['thigh.R'][0])
        pose.root = np.array([0, ankle[1] + np.sqrt(self.leg_length(9)**2 - side**2 - (place - ankle[2])**2), place])
        self.plant(pose.solve(), self.feet)
        return pose


class LateralRaise(Standing):
    def solve(self, moment):
        p, level = self.p, moment.level

        def build(place):
            pose = self.stand(place, moment.air, moment.speed)
            angle = np.radians(blend(*p['lift'], level))
            plane = np.radians(blend(*p['plane'], level))
            upper = np.array([np.sin(angle) * np.cos(plane), -np.cos(angle), np.sin(angle) * np.sin(plane)])
            props = {}
            for side, _ in SIDES:
                self.rhythm(pose, side, upper, 3)
                props[f'dumbbell.{side}'] = self.carry(pose, side, upper, (0, 0, 1), blend(*p['elbow'], level),
                                                       blend(*p['twist'], level), blend(*p['wrist'], level))
            return pose, props, [(value[0], p['load'] / 2) for value in props.values()]

        return self.balance(build, self.midfoot)


class OverheadPress(Standing):
    def solve(self, moment):
        p, level = self.p, moment.level

        def build(place):
            pose = self.stand(place, moment.air, moment.speed)
            props = {}
            for side, sign in SIDES:
                start = pose.point('chest', np.array(p['start']) * [sign, 1, 1] + self.lift)
                end = pose.point('chest', np.array(p['end']) * [sign, 1, 1] + self.lift)
                contact = blend(start, end, level)
                contact[0] += sign * p['bow'] * np.sin(np.pi * level) * level
                pole = np.array([sign * 0.75, -0.55, blend(0.35, 0.25, level)])
                upper = np.array([0.75, -0.5, 0.35])
                for _ in range(6):
                    self.rhythm(pose, side, upper, 2)
                    self.hold(pose, side, self.handle_grip, contact, np.array([sign, blend(p['cant'], 0, level), 0.0]),
                              np.array([0, 1, 0.0]), pole, blend(12, 6, level))
                    upper = (pose.position[f'forearm.{side}'] - pose.position[f'upperarm.{side}']) * [sign, 1, 1]
                props[f'dumbbell.{side}'] = self.dumbbell(pose, side)
            return pose, props, [(value[0], p['load'] / 2) for value in props.values()]

        return self.balance(build, self.midfoot)


class PullUp(Solver):
    def body(self, level, air, height, place):
        p = self.p
        arch = blend(2, 10, level)
        curve = (-0.5 * arch, -0.3 * arch, -0.3 * arch - 0.4 * air, -0.4 * arch - 0.5 * air)
        pose = self.trunk(blend(*p['lean'], level), curve, blend(*p['neck'], level))
        for side, sign in SIDES:
            pose.local[f'thigh.{side}'] = rotation(X, -blend(*p['hip'], level)) * rotation(Z, sign * -1.0)
            pose.local[f'shin.{side}'] = rotation(X, blend(*p['knee'], level))
            pose.local[f'foot.{side}'] = rotation(X, p['ankle'])
        pose.root = np.array([0, height, place])
        return pose.solve()

    def solve(self, moment):
        p, level = self.p, moment.level
        height, place = blend(*p['height'], level), blend(*p['place'], level)
        place += p['bow'] * np.sin(np.pi * level) ** 2
        pose = self.body(level, moment.air, height, place)
        half = p['gripWidth'] / 2
        for side, sign in SIDES:
            contact = np.array([sign * half, 2.12, 0.0])
            pole = np.array([sign * 0.7, -0.6, blend(0.35, 0.10, level)])
            upper = np.array([0.35, 1.0, 0.1])
            for _ in range(8):
                self.rhythm(pose, side, upper, blend(*p['retraction'], level))
                pose.local[f'clavicle.{side}'] = pose.local[f'clavicle.{side}'] * rotation(Z, sign * blend(*p['shrug'], level))
                pose.solve()
                self.hold(pose, side, self.bar_grip, contact, np.array([sign, 0, 0.0]), np.array([0, 1, 0.12]), pole, 4, 1)
                upper = (pose.position[f'forearm.{side}'] - pose.position[f'upperarm.{side}']) * [sign, 1, 1]
        return pose.finish_helpers(), {}


SOLVERS = {
    'squat': Squat, 'hinge': Hinge, 'row': Row, 'calf-raise': CalfRaise, 'lunge': Lunge, 'curl': Curl,
    'bench-press': BenchPress, 'skull-crusher': SkullCrusher, 'hip-thrust': HipThrust, 'crunch': Crunch,
    'push-up': PushUp, 'lateral-raise': LateralRaise, 'overhead-press': OverheadPress, 'pull-up': PullUp,
}
