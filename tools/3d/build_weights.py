import argparse
from pathlib import Path

import numpy as np
import pyamg
import scipy.sparse as sparse
from scipy import ndimage

import rig
from build_geometry import Library

BODY_LOW = np.array([-0.345, -0.025, -0.06])
BODY_SIZE = 0.004
BODY_SHAPE = (87, 420, 78)
HAND_LOW = np.array([-0.335, 0.655, 0.075])
HAND_SIZE = 0.0015
HAND_SHAPE = (88, 118, 84)


def surface_samples(points, triangles, spacing, seed=3):
    generator = np.random.default_rng(seed)
    a, b, c = (points[triangles[:, corner]] for corner in range(3))
    areas = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2
    counts = np.maximum(1, np.ceil(areas / (spacing * spacing) * 4).astype(int))
    owner = np.repeat(np.arange(len(triangles)), counts)
    u, v = generator.random(len(owner)), generator.random(len(owner))
    flip = u + v > 1
    u[flip], v[flip] = 1 - u[flip], 1 - v[flip]
    samples = a[owner] + u[:, None] * (b - a)[owner] + v[:, None] * (c - a)[owner]
    return np.concatenate([points, samples])


def mark(grid, samples, low, size):
    index = np.floor((samples - low) / size).astype(int)
    inside = ((index >= 0) & (index < np.array(grid.shape))).all(axis=1)
    grid[tuple(index[inside].T)] = True


def solve_field(library, low, size, shape, joints, boundary=None):
    points, triangles = library.load('skin')
    centers = points[triangles].mean(axis=1)
    high = low + np.array(shape) * size
    near = ((centers > low - 0.01) & (centers < high + 0.01)).all(axis=1)
    shell = np.zeros(shape, dtype=bool)
    mark(shell, surface_samples(points, triangles[near], size), low, size)
    labels, _ = ndimage.label(~shell)
    seeds = [(0, -1, -1), (0, 0, 0), (0, -1, 0), (0, 0, -1)]
    outside = np.isin(labels, [labels[seed] for seed in seeds if labels[seed] > 0])
    inside = ~outside
    owner = np.full(shape, -1, dtype=np.int16)
    for name in library.bones():
        joint = rig.bone_joint(name)
        if joint not in joints or joint == 'knee-mid':
            continue
        points, triangles = library.load(name)
        if (points.max(axis=0) < low).any() or (points.min(axis=0) > high).any():
            continue
        solid = np.zeros(shape, dtype=bool)
        mark(solid, surface_samples(points, triangles, size), low, size)
        solid = ndimage.binary_fill_holes(ndimage.binary_closing(solid, iterations=1) | solid)
        owner[solid] = joints.index(joint)
    if boundary is None:
        heights = low[1] + (np.arange(shape[1]) + 0.5) * size
        depth = low[2] + (np.arange(shape[2]) + 0.5) * size
        above = heights[:, None] - 1.492 + (depth[None, :] - 0.08) * 0.35 > 0
        owner[np.broadcast_to(above, shape) & inside] = joints.index('head')
    inside |= owner >= 0
    known = owner >= 0
    frozen = ~inside | known
    edge = np.zeros(shape, dtype=bool)
    if boundary is not None:
        edge[:, -1], edge[-1] = True, True
        frozen |= edge
    fixed = np.zeros((len(joints), *shape), dtype=np.float32)
    for index in range(len(joints)):
        fixed[index][owner == index] = 1.0
        if boundary is not None:
            fixed[index] = np.where(edge & ~known, boundary[index], fixed[index])
    free = ~frozen
    number = np.full(shape, -1, dtype=np.int64)
    number[free] = np.arange(free.sum())
    diagonal = np.zeros(free.sum())
    right = np.zeros((free.sum(), len(joints)))
    rows, columns = [], []
    cells = np.stack(np.nonzero(free))
    for axis in range(3):
        for shift in (-1, 1):
            other = cells.copy()
            other[axis] += shift
            valid = (other[axis] >= 0) & (other[axis] < shape[axis])
            valid[valid] &= inside[tuple(other[:, valid])]
            home = number[tuple(cells[:, valid])]
            target = tuple(other[:, valid])
            diagonal[home] += 1
            away = number[target]
            linked = away >= 0
            rows.append(home[linked])
            columns.append(away[linked])
            loads = fixed[(slice(None), *target)][:, ~linked].T
            np.add.at(right, home[~linked], loads)
    rows, columns = np.concatenate(rows), np.concatenate(columns)
    lonely = diagonal == 0
    diagonal[lonely] = 1
    laplacian = sparse.csr_matrix((-np.ones(len(rows)), (rows, columns)), shape=(len(diagonal), len(diagonal)))
    laplacian = laplacian + sparse.diags(diagonal * (1 + 1e-7))
    solver = pyamg.ruge_stuben_solver(laplacian.tocsr(), max_coarse=200)
    fields = fixed
    for index in range(len(joints)):
        if right[:, index].any():
            fields[index][free] = solver.solve(right[:, index], tol=1e-6, accel='cg')
            print(joints[index], float(fields[index].max()), flush=True)
    solved = inside & (fields.sum(axis=0) > 0.9)
    nearest = ndimage.distance_transform_edt(~solved, return_distances=False, return_indices=True)
    return fields[:, nearest[0], nearest[1], nearest[2]]


def sample(fields, low, size, points):
    coordinates = ((points - low) / size - 0.5).T
    return np.stack([ndimage.map_coordinates(field, coordinates, order=1, mode='nearest') for field in fields], axis=1)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    arguments = parser.parse_args()
    library = Library(arguments.source)
    joints = [name for name in rig.CENTRAL + rig.SIDE if name not in rig.HELPERS]
    body = solve_field(library, BODY_LOW, BODY_SIZE, BODY_SHAPE, joints)
    axes = [HAND_LOW[axis] + (np.arange(HAND_SHAPE[axis]) + 0.5) * HAND_SIZE for axis in range(3)]
    grid = np.stack(np.meshgrid(*axes, indexing='ij'), axis=-1).reshape(-1, 3)
    boundary = sample(body, BODY_LOW, BODY_SIZE, grid).T.reshape(len(joints), *HAND_SHAPE)
    hand = solve_field(library, HAND_LOW, HAND_SIZE, HAND_SHAPE, joints, boundary)
    np.savez(arguments.output, joints=joints, body=body.astype(np.float16), hand=hand.astype(np.float16))


if __name__ == '__main__':
    main()
