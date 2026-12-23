import argparse
from pathlib import Path

from export_body import read_parts

import numpy as np
import trimesh
from PIL import Image
from scipy.ndimage import distance_transform_edt
from trimesh.ray.ray_pyembree import RayMeshIntersector

import mesh_ops as ops

EXTRUSION = 0.0025
REACH = 0.0075
LEVELS = {'high': 4096, 'medium': 2048, 'low': 1024}
QUALITY = {'high': (62, 60), 'medium': (70, 66), 'low': (76, 72)}


def rasterize(uvs, size):
    pixels = uvs * size - 0.5
    texels, owners, weights = [], [], []
    low = np.floor(pixels.min(axis=1)).astype(int)
    high = np.ceil(pixels.max(axis=1)).astype(int)
    a, b, c = pixels[:, 0], pixels[:, 1], pixels[:, 2]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    extent = high - low + 1
    shapes = np.maximum(extent[:, 0], 1) * 100000 + np.maximum(extent[:, 1], 1)
    order = np.argsort(shapes)
    boundaries = np.flatnonzero(np.diff(shapes[order])) + 1
    for group in np.split(order, boundaries):
        width, height = extent[group[0]]
        grid = np.stack(np.meshgrid(np.arange(width), np.arange(height), indexing='xy'), axis=-1).reshape(-1, 2)
        for chunk in np.array_split(group, max(1, len(group) * len(grid) // 4_000_000)):
            position = low[chunk][:, None, :] + grid[None, :, :]
            delta = position - a[chunk][:, None, :]
            ab, ac = (b - a)[chunk][:, None, :], (c - a)[chunk][:, None, :]
            scale = np.where(np.abs(area[chunk]) < 1e-12, np.inf, area[chunk])[:, None]
            v = (delta[..., 0] * ac[..., 1] - delta[..., 1] * ac[..., 0]) / scale
            w = (ab[..., 0] * delta[..., 1] - ab[..., 1] * delta[..., 0]) / scale
            inside = (v >= -0.02) & (w >= -0.02) & (v + w <= 1.02)
            row, column = np.nonzero(inside)
            texels.append(position[row, column])
            owners.append(chunk[row])
            weights.append(np.stack([1 - v[row, column] - w[row, column], v[row, column], w[row, column]], axis=1))
    texels = np.concatenate(texels)
    owners, weights = np.concatenate(owners), np.concatenate(weights)
    valid = ((texels >= 0) & (texels < size)).all(axis=1)
    return texels[valid], owners[valid], weights[valid]


def interpolate(values, triangles, owners, weights):
    return np.einsum('ij,ijk->ik', weights, values[triangles[owners]])


def unit(vectors):
    return vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-12)


def tangent_coordinates(points, triangles, uvs, owners, normals, target):
    corners = points[triangles[owners]]
    first, second = corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]
    flat = uvs[owners]
    s, t = flat[:, 1] - flat[:, 0], flat[:, 2] - flat[:, 0]
    first_side, second_side = np.cross(second, normals), np.cross(normals, first)
    tangent = first_side * s[:, [0]] + second_side * t[:, [0]]
    bitangent = -(first_side * s[:, [1]] + second_side * t[:, [1]])
    orientation = np.sign(np.einsum('ij,ij->i', np.cross(first, second), normals))[:, None]
    tangent, bitangent = tangent * orientation, bitangent * orientation
    length = np.sqrt(np.maximum((tangent**2).sum(axis=1), (bitangent**2).sum(axis=1)))
    length = np.maximum(length, 1e-20)[:, None]
    frame = np.stack([tangent / length, bitangent / length, normals], axis=2)
    frame += np.eye(3) * 1e-6
    return unit(np.linalg.solve(frame, target[:, :, None])[:, :, 0])


def cast(high, faces, starts, directions):
    intersector = RayMeshIntersector(trimesh.Trimesh(high, faces, process=False))
    hits, rays, hit_faces = intersector.intersects_location(starts, directions, multiple_hits=False)
    near = np.linalg.norm(hits - starts[rays], axis=1) < REACH
    return hits[near], rays[near], hit_faces[near]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('high', type=Path)
    parser.add_argument('low', type=Path)
    parser.add_argument('output', type=Path)
    arguments = parser.parse_args()
    size = LEVELS['high']
    normal = np.zeros((size, size, 3), dtype=np.float32)
    normal[..., 2] = 1
    color = np.zeros((size, size, 3), dtype=np.float32)
    filled = np.zeros((size, size), dtype=bool)
    for part in read_parts(arguments.low):
        data = np.load(arguments.high / f"{part['node']}__{part['name'].replace(' ', '_')}.npz")
        high, faces, tint = data['points'].astype(np.float64), data['triangles'].astype(np.int64), data['colors']
        high_normals = ops.vertex_normals(high, faces)
        uvs = part['uvs'].reshape(-1, 3, 2).astype(np.float64)
        texels, owners, weights = rasterize(uvs, size)
        positions = interpolate(part['points'], part['triangles'], owners, weights)
        normals = unit(interpolate(part['normals'].astype(np.float64), part['triangles'], owners, weights))
        hits, rays, hit_faces = cast(high, faces, positions + normals * EXTRUSION, -normals)
        corners = high[faces[hit_faces]]
        shares = trimesh.triangles.points_to_barycentric(corners, hits)
        sculpted = unit(interpolate(high_normals, faces, hit_faces, np.clip(shares, 0, 1)))
        aligned = np.einsum('ij,ij->i', sculpted, normals[rays]) > 0.15
        columns, rows = texels[rays[aligned]].T
        coordinates = tangent_coordinates(
            part['points'], part['triangles'], uvs, owners[rays[aligned]], normals[rays[aligned]], sculpted[aligned])
        coordinates[:, 2] = np.maximum(coordinates[:, 2], 0.2)
        normal[rows, columns] = unit(coordinates)
        color[rows, columns] = interpolate(tint, faces, hit_faces[aligned], np.clip(shares[aligned], 0, 1))
        filled[rows, columns] = True
        print(part['node'], part['name'], len(texels), round(float(aligned.sum() / len(texels)), 3), flush=True)
    distance, nearest = distance_transform_edt(~filled, return_indices=True)
    margin = distance < 24
    normal[margin] = normal[nearest[0][margin], nearest[1][margin]]
    color[margin] = color[nearest[0][margin], nearest[1][margin]]
    color[~margin] = color[filled].mean(axis=0)
    arguments.output.mkdir(parents=True, exist_ok=True)
    for level, target in LEVELS.items():
        factor = size // target
        shape = (target, factor, target, factor, 3)
        reduced = normal.reshape(shape).mean(axis=(1, 3))
        reduced /= np.linalg.norm(reduced, axis=2, keepdims=True)
        flat = color.reshape(shape).mean(axis=(1, 3))
        normal_quality, color_quality = QUALITY[level]
        for label, values, quality in (('normal', reduced * 0.5 + 0.5, normal_quality), ('color', flat, color_quality)):
            image = Image.fromarray((np.clip(values, 0, 1) * 255 + 0.5).astype(np.uint8))
            path = arguments.output / f'{label}-{level}.webp'
            image.save(path, quality=quality, method=6)
            print(path.name, path.stat().st_size // 1000, 'KB')


if __name__ == '__main__':
    main()
