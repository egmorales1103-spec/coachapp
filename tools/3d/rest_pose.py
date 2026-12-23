import argparse
import json
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

from kinematics import Pose, Skeleton, rotation

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
ARM_ABDUCTION = 11.0
ELBOW_FLEXION = 14.0
PRONATION = 78.0
FINGER_CURL = {'index': (14, 18, 10), 'middle': (18, 22, 12), 'ring': (21, 25, 14), 'pinky': (23, 26, 15)}
THUMB_CURL = (6, 10, 14)


def aim(pose, joint, child, direction):
    skeleton = pose.skeleton
    current = pose.world[joint].apply(skeleton.rest[child] - skeleton.rest[joint])
    current, wanted = current / np.linalg.norm(current), np.array(direction) / np.linalg.norm(direction)
    axis = np.cross(current, wanted)
    size = np.linalg.norm(axis)
    if size > 1e-9:
        turn = Rotation.from_rotvec(axis / size * np.arctan2(size, current @ wanted))
        pose.set_world(joint, turn * pose.world[joint])


def natural_stand(skeleton):
    pose = Pose(skeleton).solve()
    for side, sign in (('R', -1), ('L', 1)):
        spread = np.radians(ARM_ABDUCTION)
        aim(pose, f'upperarm.{side}', f'forearm.{side}', (sign * np.sin(spread), -np.cos(spread), -0.02))
        flexion = np.radians(ELBOW_FLEXION)
        aim(pose, f'forearm.{side}', f'hand.{side}', (sign * 0.10, -np.cos(flexion), np.sin(flexion)))
        fore, hand = f'forearm.{side}', f'hand.{side}'
        shaft = skeleton.rest[hand] - skeleton.rest[fore]
        pose.local[f'radius.{side}'] = rotation(shaft, sign * PRONATION)
        pose.solve()
        knuckles = skeleton.rest[f'pinky-1.{side}'] - skeleton.rest[f'index-1.{side}']
        for finger, angles in FINGER_CURL.items():
            for index, angle in enumerate(angles):
                pose.local[f'{finger}-{index + 1}.{side}'] = rotation(knuckles, sign * angle)
        along = skeleton.rest[f'thumb-3.{side}']
        hinge = np.cross(along - skeleton.rest[f'thumb-1.{side}'], Z)
        for index, angle in enumerate(THUMB_CURL):
            pose.local[f'thumb-{index + 1}.{side}'] = rotation(hinge, angle)
    return pose.finish_helpers()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('build', type=Path)
    arguments = parser.parse_args()
    pose = natural_stand(Skeleton(arguments.build / 'skeleton.json'))
    moving = {name: [round(float(value), 5) for value in turn] for name, turn in pose.quaternions().items()
              if abs(turn[3]) < 1 - 1e-7}
    (arguments.build / 'rest-pose.json').write_text(json.dumps(moving), encoding='utf8')


if __name__ == '__main__':
    main()
