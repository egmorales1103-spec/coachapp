import argparse
from pathlib import Path

import numpy as np


def read_obj(path):
    positions = []
    faces = []
    with open(path, 'rb') as handle:
        for line in handle:
            if line.startswith(b'v '):
                positions.append(line[2:])
            elif line.startswith(b'f '):
                faces.append([token.split(b'/')[0] for token in line[2:].split()])
    points = np.array(b' '.join(positions).split(), dtype=np.float64).reshape(-1, 3)
    triangles = np.array(faces, dtype=np.int64) - 1
    return points, triangles


def weld(points, triangles, tolerance=1e-5):
    keys = np.round(points / tolerance).astype(np.int64)
    _, first, inverse = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    welded = inverse.reshape(-1)[triangles]
    distinct = (
        (welded[:, 0] != welded[:, 1]) & (welded[:, 1] != welded[:, 2]) & (welded[:, 0] != welded[:, 2])
    )
    return points[first], welded[distinct]


def to_app_axes(points):
    return np.stack([points[:, 0], points[:, 2], -points[:, 1]], axis=1) / 1000.0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    arguments = parser.parse_args()
    output = arguments.source / 'npz'
    output.mkdir(exist_ok=True)
    for line in (arguments.source / 'selection.tsv').read_text(encoding='utf8').splitlines():
        identifier, name = line.split('\t')
        target = output / f'{identifier}.npz'
        source = arguments.source / 'obj' / f'{identifier}.obj'
        if target.exists() or not source.exists():
            continue
        points, triangles = weld(*read_obj(source))
        points = to_app_axes(points)
        np.savez(target, points=points.astype(np.float32), triangles=triangles.astype(np.int32), name=name)
        print(identifier, name, len(points), len(triangles), points.min(0).round(3), points.max(0).round(3), flush=True)


if __name__ == '__main__':
    main()
