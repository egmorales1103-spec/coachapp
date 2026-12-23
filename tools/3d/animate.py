import argparse
import json
from pathlib import Path

import numpy as np

from glb import GlbWriter, add_skeleton
from kinematics import Skeleton
from solvers import SOLVERS
from surface import Surface
from tempo import read_moment

FRAMES_PER_SECOND = 30


def bake(skeleton, surface, exercise):
    duration = sum(step['seconds'] for step in exercise['timeline'])
    times = np.linspace(0, duration, int(round(duration * FRAMES_PER_SECOND)) + 1)
    solver = SOLVERS[exercise['solver']](skeleton, surface, exercise['parameters'])
    frames = [solver.solve(read_moment(exercise['timeline'], seconds, duration)) for seconds in times]
    return times, [pose for pose, _ in frames], [props for _, props in frames]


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
    surface = Surface(arguments.build / 'body-low-source.glb')
    for path in arguments.exercises:
        exercise = json.loads(path.read_text(encoding='utf8'))
        times, poses, props = bake(skeleton, surface, exercise)
        output = arguments.build / 'exercises' / f"{exercise['id']}.glb"
        export(skeleton, exercise, times, poses, props, output)
        contact = max(surface.self_contact(pose) for pose in poses[::4])
        print(exercise['id'], round(float(times[-1]), 3), len(times), output.stat().st_size,
              f'contacto propio {contact * 1000:.1f} mm')


if __name__ == '__main__':
    main()
