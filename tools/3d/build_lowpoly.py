import argparse
from pathlib import Path

import bpy
import numpy as np
import xatlas
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

import mesh_ops as ops

BUDGET = {
    'muscle': 82000, 'passive.muscles': 14000, 'passive.tendons': 5000, 'passive.bones': 10000,
    'passive.fascia': 7000, 'head': 10000, 'hand': 5200, 'foot': 4200, 'wrist cuff': 3000,
    'right knee capsule': 1600,
}
TEXEL_DENSITY = {'passive.bones': 0.45, 'passive.fascia': 0.16, 'passive.skin': 0.4, 'passive.tendons': 0.7,
                 'passive.muscles': 0.75}
HIDDEN_DENSITY = 0.28
ATLAS_SIZE = 4096
ENVELOPED = {
    'rectus-abdominis', 'biceps-brachii', 'brachialis', 'brachioradialis', 'triceps-brachii', 'forearm-flexors',
    'forearm-extensors', 'adductors', 'passive.muscles',
}
ENVELOPE = {'size': 0.0014, 'radius': 0.0040}
RELAXATION = {'solid': 3, 'thin': 10, 'fibrous': 60}
THIN = {'pectoralis-major', 'latissimus-dorsi', 'teres-major', 'passive.tendons', 'passive.muscles'}
LEVELS = {
    'high': {'share': 1.0, 'floor': 160, 'padding': 3, 'hidden': 0.0, 'enveloped': False},
    'medium': {'share': 0.35, 'floor': 60, 'padding': 5, 'hidden': 0.002, 'enveloped': False},
    'low': {'share': 0.20, 'floor': 90, 'padding': 8, 'hidden': 0.012, 'enveloped': True},
}


def budget_key(node, name):
    if node == 'passive.skin' or name in BUDGET:
        return name
    return node if node in BUDGET else 'muscle'


def to_blender(points):
    return np.stack([points[:, 0], -points[:, 2], points[:, 1]], axis=1)


def from_blender(points):
    return np.stack([points[:, 0], points[:, 2], -points[:, 1]], axis=1)


def create_object(name, points, triangles, colors=None):
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(points))
    mesh.vertices.foreach_set('co', to_blender(points).ravel().astype(np.float32))
    mesh.loops.add(triangles.size)
    mesh.loops.foreach_set('vertex_index', triangles.ravel().astype(np.int32))
    mesh.polygons.add(len(triangles))
    mesh.polygons.foreach_set('loop_start', np.arange(0, triangles.size, 3, dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.polygons.foreach_set('use_smooth', np.ones(len(triangles), dtype=bool))
    if colors is not None:
        linear = np.where(colors < 0.04045, colors / 12.92, ((colors + 0.055) / 1.055) ** 2.4)
        layer = mesh.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT')
        layer.data.foreach_set('color', np.c_[linear, np.ones(len(linear))].ravel().astype(np.float32))
    body = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(body)
    return body


def read_mesh(mesh):
    points = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get('co', points)
    corners = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get('vertex_index', corners)
    return from_blender(points.reshape(-1, 3).astype(np.float64)), corners.reshape(-1, 3).astype(np.int64)


def select_only(*bodies):
    bpy.ops.object.select_all(action='DESELECT')
    for body in bodies:
        body.select_set(True)
    bpy.context.view_layer.objects.active = bodies[0]


def decimate(points, triangles, target):
    body = create_object('source', points, triangles)
    select_only(body)
    modifier = body.modifiers.new('decimate', 'DECIMATE')
    modifier.ratio = min(1.0, target / len(triangles))
    modifier.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    result = read_mesh(body.data)
    mesh = body.data
    bpy.data.objects.remove(body)
    bpy.data.meshes.remove(mesh)
    return result


def scene_caster(parts):
    pieces, faces, offset = [], [], 0
    for part in parts:
        sides = [1.0] if part['central'] else [1.0, -1.0]
        for side in sides:
            pieces.append(part['points'] * [side, 1, 1])
            faces.append(part['triangles'] + offset)
            offset += len(part['points'])
    return ops.caster(np.concatenate(pieces), np.concatenate(faces))


def face_visibility(points, triangles, intersector, samples):
    normals = ops.face_normals(points, triangles)
    areas = np.linalg.norm(normals, axis=1) / 2
    normals = normals / np.maximum(areas[:, None] * 2, 1e-20)
    return ops.openness(points[triangles].mean(axis=1), normals, intersector, samples=samples), areas


def island_labels(corners, uvs):
    keys = np.concatenate([corners.reshape(-1, 1).astype(np.float64), np.round(uvs * 1e6)], axis=1)
    _, inverse = np.unique(keys, axis=0, return_inverse=True)
    linked = inverse.reshape(-1, 3)
    edges = np.concatenate([linked[:, [0, 1]], linked[:, [1, 2]]])
    size = inverse.max() + 1
    graph = coo_matrix((np.ones(len(edges)), (edges[:, 0], edges[:, 1])), shape=(size, size))
    _, labels = connected_components(graph, directed=False)
    return labels[linked[:, 0]]


def spread(corners, labels, count):
    size = corners.shape[2]
    low, high = np.full((count, size), np.inf), np.full((count, size), -np.inf)
    np.minimum.at(low, labels, corners.min(axis=1))
    np.maximum.at(high, labels, corners.max(axis=1))
    return np.linalg.norm(high - low, axis=1)


def unwrap(body, node, visibility, areas, passes):
    select_only(body)
    points, triangles = read_mesh(body.data)
    relaxed = ops.smooth_values(points, triangles, passes)
    body.data.vertices.foreach_set('co', to_blender(relaxed).ravel().astype(np.float32))
    body.data.update()
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.48, island_margin=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    body.data.vertices.foreach_set('co', to_blender(points).ravel().astype(np.float32))
    body.data.update()
    layer = body.data.uv_layers.active.data
    uvs = np.empty(len(layer) * 2, dtype=np.float32)
    layer.foreach_get('uv', uvs)
    uvs = uvs.reshape(-1, 2).astype(np.float64)
    _, corners = read_mesh(body.data)
    labels = island_labels(corners, uvs)
    triangles = uvs.reshape(-1, 3, 2)
    first, second = triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0]
    uv_area = np.abs(first[:, 0] * second[:, 1] - first[:, 1] * second[:, 0]) / 2
    count = labels.max() + 1
    world = np.bincount(labels, weights=areas, minlength=count)
    flat = np.bincount(labels, weights=uv_area, minlength=count)
    seen = np.bincount(labels, weights=areas * visibility, minlength=count) / np.maximum(world, 1e-20)
    density = TEXEL_DENSITY.get(node, 1.0) * (HIDDEN_DENSITY + (1 - HIDDEN_DENSITY) * ops.smoothstep(0.0, 0.10, seen))
    scale = np.sqrt(world / np.maximum(flat, 1e-20)) * density
    scale = np.minimum(scale, 1.6 * density * spread(points[corners], labels, count) / np.maximum(spread(triangles, labels, count), 1e-20))
    columns = np.arange(count) % 97
    triangles = triangles * scale[labels][:, None, None] + columns[labels][:, None, None]
    layer.foreach_set('uv', triangles.reshape(-1).astype(np.float32))


def edge_lengths(corners):
    return np.linalg.norm(corners - np.roll(corners, 1, axis=1), axis=2)


def arrange(charts, density, padding):
    atlas = xatlas.Atlas()
    for uvs, faces in charts:
        atlas.add_uv_mesh(uvs, faces)
    options = xatlas.PackOptions()
    options.padding, options.resolution, options.texels_per_unit, options.bilinear = padding, 0, density, True
    atlas.generate(xatlas.ChartOptions(), options)
    if atlas.atlas_count != 1:
        raise RuntimeError(f'{atlas.atlas_count} atlases')
    return atlas, max(atlas.width, atlas.height)


def pack(bodies, padding):
    charts, layers, lengths = [], [], []
    for body in bodies:
        layer = body.data.uv_layers.active.data
        flat = np.empty(len(layer) * 2, dtype=np.float32)
        layer.foreach_get('uv', flat)
        flat = flat.reshape(-1, 2) * 10
        _, corners = read_mesh(body.data)
        keys = np.concatenate([corners.reshape(-1, 1).astype(np.float64), np.round(flat * 1e5)], axis=1)
        _, first, inverse = np.unique(keys, axis=0, return_index=True, return_inverse=True)
        charts.append((flat[first], inverse.reshape(-1, 3).astype(np.uint32)))
        layers.append(layer)
        lengths.append(edge_lengths(flat.reshape(-1, 3, 2)))
    density = 250.0
    for _ in range(4):
        atlas, side = arrange(charts, density, padding)
        print('atlas', atlas.chart_count, side, round(density, 1), flush=True)
        if abs(side - ATLAS_SIZE) < 40:
            break
        density *= ATLAS_SIZE / side
    for index, (layer, length) in enumerate(zip(layers, lengths)):
        _, faces, packed = atlas[index]
        corners = np.clip(packed * [atlas.width / side, atlas.height / side], 0, 1)[faces]
        torn = np.abs(edge_lengths(corners) * side - length * density).max(axis=1) > 3
        corners[torn] = corners[torn][:, :1]
        layer.foreach_set('uv', corners.reshape(-1).astype(np.float32))


def read_sources(folder):
    parts = []
    for file in sorted(folder.glob('*.npz')):
        data = np.load(file)
        parts.append({
            'file': file.stem, 'node': str(data['node']), 'name': str(data['name']), 'central': bool(data['central']),
            'points': data['points'].astype(np.float64), 'triangles': data['triangles'].astype(np.int64),
        })
    return parts


def rate_visibility(parts):
    intersector = scene_caster(parts)
    for part in parts:
        step = max(1, len(part['triangles']) // 6000)
        seen, areas = face_visibility(part['points'], part['triangles'][::step], intersector, 24)
        part['share'] = float((areas * (0.22 + ops.smoothstep(0.0, 0.08, seen))).sum() * step)
        part['seen'] = float((areas * seen).sum() / areas.sum())


def relaxation(part, enveloped):
    if enveloped or part['name'] == 'linea alba':
        return RELAXATION['solid']
    return RELAXATION['thin' if part['node'] in THIN else 'fibrous']


def build_level(parts, level, output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kept = [part for part in parts if part['seen'] >= level['hidden'] or not part['node'].startswith('passive')]
    shares = {}
    for part in kept:
        key = budget_key(part['node'], part['name'])
        shares[key] = shares.get(key, 0.0) + part['share']
    for part in kept:
        key = budget_key(part['node'], part['name'])
        least = level['floor'] / (2 if key == 'passive.bones' else 1)
        target = max(int(least), int(BUDGET[key] * level['share'] * part['share'] / shares[key]))
        part['relaxation'] = relaxation(part, level['enveloped'] and part['node'] in ENVELOPED)
        if level['enveloped'] and part['node'] in ENVELOPED:
            part['points'], part['triangles'] = ops.envelope(*part['source'], **ENVELOPE)
        part['points'], part['triangles'] = decimate(part['points'], part['triangles'], target)
    intersector = scene_caster(kept)
    bodies = []
    for part in kept:
        seen, areas = face_visibility(part['points'], part['triangles'], intersector, 48)
        body = create_object(part['file'], part['points'], part['triangles'])
        body['node'], body['part'], body['central'] = part['node'], part['name'], part['central']
        unwrap(body, part['node'], seen, areas, part['relaxation'])
        bodies.append(body)
    pack(bodies, level['padding'])
    bpy.ops.wm.save_as_mainfile(filepath=str(output.resolve()))
    print(output.name, 'parts', len(kept), 'triangles', sum(len(part['triangles']) for part in kept), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('high', type=Path)
    parser.add_argument('build', type=Path)
    arguments = parser.parse_args()
    parts = read_sources(arguments.high)
    rate_visibility(parts)
    for part in parts:
        part['points'] = ops.taubin(part['points'], part['triangles'], 8)
        part['source'] = part['points'], part['triangles']
    for name, level in LEVELS.items():
        build_level(parts, level, arguments.build / f'low-{name}.blend')


if __name__ == '__main__':
    main()
