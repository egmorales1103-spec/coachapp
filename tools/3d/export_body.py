import argparse
import json
from pathlib import Path

import bpy
import numpy as np
from scipy.spatial import cKDTree

import mesh_ops as ops
import rig
from build_geometry import WRIST_AXIS, WRIST_ORIGIN, Library
from build_lowpoly import LEVELS, from_blender, read_mesh, scene_caster
from build_weights import BODY_LOW, BODY_SIZE, HAND_LOW, HAND_SHAPE, HAND_SIZE, sample
from glb import GlbWriter, add_skeleton

DESCENDANTS = {}


def descendants(joint):
    if joint not in DESCENDANTS:
        chosen = {joint}
        changed = True
        while changed:
            grown = chosen | {name for name, parent in rig.PARENT.items() if parent in chosen}
            changed = grown != chosen
            chosen = grown
        DESCENDANTS[joint] = chosen - set(rig.HELPERS)
    return DESCENDANTS[joint]


def side_joints(library):
    right = rig.rest_joints(lambda name: library.load(name)[0])
    joints = {}
    for name in rig.CENTRAL:
        joints[name] = right[name]
    for name in rig.SIDE:
        joints[f'{name}.R'] = right[name]
        joints[f'{name}.L'] = right[name] * [-1, 1, 1]
    return joints, right


def field_weights(fields, points):
    weights = sample(fields['body'], BODY_LOW, BODY_SIZE, points)
    high = HAND_LOW + np.array(HAND_SHAPE) * HAND_SIZE
    margin = np.minimum(points - HAND_LOW, high - points).min(axis=1)
    near = margin > 0
    if near.any():
        blend = ops.smoothstep(0.0, 0.012, margin[near])[:, None]
        hand = sample(fields['hand'], HAND_LOW, HAND_SIZE, points[near])
        weights[near] += blend * (hand - weights[near])
    weights = np.clip(weights, 0, None)
    return weights / np.maximum(weights.sum(axis=1, keepdims=True), 1e-9)


ORIGIN_MARGIN = {'rhomboids': 0.030, 'trapezius-upper': 0.040, 'trapezius-middle': 0.055, 'trapezius-lower': 0.055,
                 'latissimus-dorsi': 0.060, 'passive.fascia': 0.055, 'passive.muscles': 0.035,
                 'pectoralis-major': 0.035, 'erector-spinae': 0.09}


LONG_SPAN = {'latissimus-dorsi': 45, 'teres-major': 30, 'pectoralis-major': 25, 'serratus-anterior': 20}
FOLD = {'latissimus-dorsi', 'teres-major'}
BLADE_RIDERS = {'latissimus-dorsi', 'teres-major', 'infraspinatus', 'rhomboids', 'passive.muscles', 'passive.fascia'}
BLADE_REACH = (0.006, 0.026)


def ride_blade(weights, names, points, blade):
    distance, _ = blade.query(points)
    follow = 1 - ops.smoothstep(*BLADE_REACH, distance)
    free_arm = [names.index(joint) for joint in descendants('upperarm')]
    follow = follow * (1 - weights[:, free_arm].sum(axis=1))
    weights *= (1 - follow)[:, None]
    weights[:, names.index('scapula')] += follow
    return weights


def anchor_origin(weights, names, points, node, name):
    limb = [names.index(joint) for joint in descendants('clavicle')]
    if name == 'trunk fascia':
        free_arm = [names.index(joint) for joint in descendants('upperarm')]
        weights[:, names.index('scapula')] += weights[:, free_arm].sum(axis=1)
        weights[:, free_arm] = 0
    margin = ORIGIN_MARGIN.get(node)
    if margin is None:
        return weights
    keep = ops.smoothstep(0.004, margin, np.abs(points[:, 0]))
    lost = weights[:, limb].sum(axis=1) * (1 - keep)
    weights[:, limb] *= keep[:, None]
    trunk = [names.index(joint) for joint in rig.CENTRAL]
    share = weights[:, trunk]
    total = share.sum(axis=1, keepdims=True)
    height = points[:, 1]
    fallback = np.zeros_like(share)
    fallback[np.arange(len(points)), np.where(height > 1.383, 5, np.where(height > 1.2266, 4, 3))] = 1
    share = np.where(total > 0.05, share / np.maximum(total, 1e-9), fallback)
    weights[:, trunk] += share * lost[:, None]
    return weights


LIMB_BOUND = {'triceps-brachii', 'biceps-brachii', 'brachialis', 'arm fascia'}
LIMB_ROOT = (1.315, 1.240)


FOREARM_TWIST = (0.15, 0.92)
FOREARM_BONES = {'right radius', 'right ulna'}


def spread_twist(weights, names, points, right):
    elbow, wrist = right['forearm'], right['hand']
    along = (points - elbow) @ (wrist - elbow) / ((wrist - elbow) @ (wrist - elbow))
    share = ops.smoothstep(*FOREARM_TWIST, along)
    still, turning = names.index('forearm'), names.index('radius')
    total = weights[:, still] + weights[:, turning]
    weights[:, still], weights[:, turning] = total * (1 - share), total * share
    return weights


def bind_cuff(points, names):
    weights = np.zeros((len(points), len(names)))
    share = ops.smoothstep(-0.010, 0.014, (points - WRIST_ORIGIN) @ WRIST_AXIS)
    weights[:, names.index('hand')], weights[:, names.index('radius')] = share, 1 - share
    return weights


def join_wrist(weights, names, points):
    station = (points - WRIST_ORIGIN) @ WRIST_AXIS
    amount = ops.smoothstep(-0.034, -0.018, station) * ops.smoothstep(0.048, 0.030, station) * (points[:, 0] < -0.17)
    return weights + (bind_cuff(points, names) - weights) * amount[:, None]


def tuck_blade_tip(points):
    low = points[:, 1].min()
    share = 1 - ops.smoothstep(low, low + 0.040, points[:, 1])
    return points + share[:, None] * [0.004, 0.010, 0.010]


def bind_limb(weights, names, points, part):
    if LIMB_BOUND.isdisjoint((part['node'], part['name'])):
        return weights
    free = [names.index(joint) for joint in descendants('upperarm')]
    held = np.setdiff1d(np.arange(len(names)), free)
    released = weights[:, held] * ops.smoothstep(*LIMB_ROOT, points[:, 1])[:, None]
    weights[:, held] -= released
    weights[:, names.index('upperarm')] += released.sum(axis=1)
    return weights


TRANSITION = {'hip-mid': (0.10, 0.78), 'knee-mid': (0.12, 0.88), 'shoulder-mid': (0.08, 0.85), 'elbow-mid': (0.12, 0.88)}


def with_helpers(weights, names, points, node):
    columns = list(names) + list(rig.HELPERS)
    result = np.concatenate([weights, np.zeros((len(weights), len(rig.HELPERS)))], axis=1)
    for helper in ('hip-mid', 'knee-mid', 'axilla' if node in FOLD else 'shoulder-mid', 'elbow-mid'):
        distal = [columns.index(name) for name in descendants(rig.HELPERS[helper])]
        others = [index for index in range(len(columns)) if index not in distal]
        amount = result[:, distal].sum(axis=1)
        low, high = (0.0, 1.0) if helper in ('axilla', 'shoulder-mid') and node in LONG_SPAN else TRANSITION[helper]
        sharp = ops.smoothstep(low, high, amount)
        if helper == 'hip-mid':
            sharp = np.maximum(sharp, ops.smoothstep(0.790, 0.695, points[:, 1]) * (amount > 0.02))
        amount = np.clip(amount, 1e-6, 1 - 1e-6)
        middle = 1 - np.abs(2 * sharp - 1)
        result[:, distal] *= (np.maximum(0, 2 * sharp - 1) / np.maximum(amount, 1e-9))[:, None]
        result[:, others] *= (np.maximum(0, 1 - 2 * sharp) / np.maximum(1 - amount, 1e-9))[:, None]
        result[:, columns.index(helper)] += middle
    return result, columns


def strongest(weights, count=4):
    order = np.argsort(-weights, axis=1)[:, :count]
    values = np.take_along_axis(weights, order, axis=1)
    values = np.where(values < 0.012, 0, values)
    values /= values.sum(axis=1, keepdims=True)
    quantized = np.floor(values * 255 + 0.5)
    quantized[:, 0] += 255 - quantized.sum(axis=1)
    order = np.where(quantized > 0, order, 0)
    return order, quantized.astype(np.uint8)


def split_seams(triangles, uvs):
    keys = np.concatenate([triangles.reshape(-1, 1).astype(np.int64), np.round(uvs * 65536).astype(np.int64)], axis=1)
    _, first, inverse = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    return triangles.reshape(-1)[first], uvs[first], inverse.reshape(-1, 3)


def read_parts(blend):
    bpy.ops.wm.open_mainfile(filepath=str(blend.resolve()))
    parts = []
    for body in sorted((item for item in bpy.context.scene.objects if item.type == 'MESH'), key=lambda item: item.name):
        mesh = body.data
        points, triangles = read_mesh(mesh)
        normals = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
        mesh.vertex_normals.foreach_get('vector', normals)
        layer = mesh.uv_layers.active.data
        uvs = np.empty(len(layer) * 2, dtype=np.float32)
        layer.foreach_get('uv', uvs)
        uvs = uvs.reshape(-1, 2)
        uvs[:, 1] = 1 - uvs[:, 1]
        parts.append({
            'node': body['node'], 'name': body['part'], 'central': bool(body['central']), 'points': points,
            'triangles': triangles, 'normals': from_blender(normals.reshape(-1, 3)), 'uvs': uvs,
        })
    return parts


def write_glb(groups, joints, order, arguments, level):
    writer = GlbWriter()
    indices = add_skeleton(writer, joints, order, rig.parent_of)
    writer.document['scenes'][0]['nodes'].append(indices['pelvis'])
    inverse = np.tile(np.eye(4, dtype=np.float32), (len(order), 1, 1))
    for position, name in enumerate(order):
        inverse[position, 3, :3] = -joints[name]
    skin = writer.add('skins', {
        'inverseBindMatrices': writer.accessor(inverse), 'joints': [indices[name] for name in order],
        'skeleton': indices['pelvis'],
    })
    writer.document['extensionsUsed'] = ['EXT_texture_webp']
    textures = {}
    for label in ('color', 'normal'):
        image = writer.image(arguments.build / 'textures' / f'{label}-{level}.webp')
        textures[label] = writer.add('textures', {'extensions': {'EXT_texture_webp': {'source': image}}, 'sampler': 0})
    writer.add('samplers', {'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071})
    materials = {}
    for label, roughness, relief in (('muscle', 0.52, 1.0), ('connective', 0.58, 0.8), ('skin', 0.72, 0.3)):
        materials[label] = writer.add('materials', {
            'name': label,
            'pbrMetallicRoughness': {
                'baseColorTexture': {'index': textures['color']}, 'metallicFactor': 0, 'roughnessFactor': roughness,
            },
            'normalTexture': {'index': textures['normal'], 'scale': relief},
        })
    kinds = {'passive.tendons': 'connective', 'passive.bones': 'connective', 'passive.fascia': 'connective',
             'passive.skin': 'skin'}
    summary = {}
    for node in sorted(groups):
        pieces = groups[node]
        offsets = np.cumsum([0, *[len(piece['POSITION']) for piece in pieces]])
        joined = {key: np.concatenate([piece[key] for piece in pieces]) for key in pieces[0] if key != 'faces'}
        faces = np.concatenate([piece['faces'] + offset for piece, offset in zip(pieces, offsets)])
        shade = (joined['COLOR_0'] * 255 + 0.5).astype(np.uint8)
        attributes = {
            'POSITION': writer.accessor(joined['POSITION'].astype(np.float32), bounds=True),
            'NORMAL': writer.accessor(joined['NORMAL'].astype(np.float32)),
            'TEXCOORD_0': writer.accessor(joined['TEXCOORD_0'].astype(np.float32)),
            'COLOR_0': writer.accessor(np.stack([shade, shade, shade, np.full(len(shade), 255, np.uint8)], axis=1),
                                       normalized=True),
            'JOINTS_0': writer.accessor(joined['JOINTS_0'].astype(np.uint8)),
            'WEIGHTS_0': writer.accessor(joined['WEIGHTS_0'], normalized=True),
        }
        mesh = writer.add('meshes', {'name': node, 'primitives': [{
            'attributes': attributes, 'indices': writer.accessor(faces.astype(np.uint32).reshape(-1)),
            'material': materials[kinds.get(node, 'muscle')],
        }]})
        extras = {'selectable': not node.startswith('passive')}
        if extras['selectable']:
            extras['muscle'], extras['side'] = node[:-2], node[-1]
        index = writer.add('nodes', {'name': node, 'mesh': mesh, 'skin': skin, 'extras': extras})
        writer.document['scenes'][0]['nodes'].append(index)
        summary[node] = {'triangles': len(faces), 'vertices': int(offsets[-1])}
    writer.save(arguments.build / f'body-{level}-source.glb')
    return summary


def assemble(parts, fields, names, order, blade, right, ground, detail):
    intersector = scene_caster(parts)
    groups = {}
    back = cKDTree(np.concatenate([part['points'] for part in parts if part['node'] == 'latissimus-dorsi']))
    for part in parts:
        points, triangles = part['points'], part['triangles']
        open_sky = ops.openness(points, part['normals'], intersector, samples=96, reach=0.09, offset=0.0008)
        shade = ops.smooth_values(open_sky, triangles, 2)
        occlusion = np.clip(0.34 + 0.66 * shade**0.8, 0, 1)
        side = np.where(points[:, 0] > 0, -1.0, 1.0)
        folded = points * np.stack([side, np.ones(len(side)), np.ones(len(side))], axis=1)
        if part['node'] == 'passive.bones' or part['name'] == 'pelvic cover':
            weights = np.zeros((len(points), len(names) + len(rig.HELPERS)))
            columns = names + list(rig.HELPERS)
            weights[:, columns.index(rig.bone_joint(part['name']))] = 1
            if part['name'] == 'right scapula':
                points = tuck_blade_tip(points)
            if part['name'] in FOREARM_BONES:
                weights = spread_twist(weights, columns, folded, right)
        elif part['name'] == 'wrist cuff':
            weights, columns = with_helpers(bind_cuff(folded, names), names, folded, part['node'])
        else:
            weights = field_weights(fields, folded)
            if part['name'] == 'trunk fascia':
                arm = weights[:, [names.index(joint) for joint in descendants('upperarm')]].sum(axis=1)
                kept = (arm[triangles] < 0.22).all(axis=1)
                part['uvs'] = part['uvs'].reshape(-1, 3, 2)[kept].reshape(-1, 2)
                triangles = part['triangles'] = triangles[kept]
                distance, _ = back.query(folded)
                points = points - part['normals'] * (0.008 * (1 - ops.smoothstep(0.012, 0.030, distance)))[:, None]
            weights = anchor_origin(weights, names, folded, part['node'], part['name'])
            if part['node'] in BLADE_RIDERS and part['node'] != 'latissimus-dorsi':
                weights = ride_blade(weights, names, folded, blade)
            weights = ops.smooth_values(weights, triangles, max(1, round(LONG_SPAN.get(part['node'], 4) * detail)))
            weights = bind_limb(weights, names, folded, part)
            weights = spread_twist(weights, names, folded, right)
            if part['node'] == 'latissimus-dorsi':
                weights = ops.smooth_values(ride_blade(weights, names, folded, blade), triangles, max(2, round(10 * detail)))
            weights /= weights.sum(axis=1, keepdims=True)
            weights = join_wrist(weights, names, folded)
            weights, columns = with_helpers(weights, names, folded, part['node'])
        picked, amounts = strongest(weights)
        source, uvs, faces = split_seams(triangles, part['uvs'])
        for mirrored in ([False] if part['central'] else [False, True]):
            flip = np.array([-1.0, 1.0, 1.0]) if mirrored else np.ones(3)
            sides = np.where((points[:, 0] > 0) != mirrored, 'L', 'R')
            table = np.array([[order.index(name if name in rig.CENTRAL else f'{name}.{label}') for name in columns]
                              for label in ('R', 'L')])
            indices = table[(sides == 'L').astype(int)[:, None], picked]
            indices = np.where(amounts > 0, indices, 0)
            suffix = '.L' if mirrored else '.R'
            node = part['node'] if part['node'].startswith('passive') else part['node'] + suffix
            group = groups.setdefault(node, [])
            group.append({
                'POSITION': (points * flip - [0, ground, 0])[source], 'NORMAL': (part['normals'] * flip)[source], 'TEXCOORD_0': uvs,
                'COLOR_0': occlusion[source], 'JOINTS_0': indices[source], 'WEIGHTS_0': amounts[source],
                'faces': faces[:, ::-1] if mirrored else faces,
            })
    return groups


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('build', type=Path)
    arguments = parser.parse_args()
    library = Library(arguments.source)
    joints, right = side_joints(library)
    data = np.load(arguments.build / 'weights.npz')
    names = [str(name) for name in data['joints']]
    fields = {key: data[key].astype(np.float32) for key in ('body', 'hand')}
    blade = cKDTree(library.load('right scapula')[0])
    order = rig.joint_order()
    levels = {level: read_parts(arguments.build / f'low-{level}.blend') for level in LEVELS}
    ground = min(part['points'][:, 1].min() for part in levels['high'])
    placed = {name: value - [0, ground, 0] for name, value in joints.items()}
    tips = {name: value - [0, ground, 0] for name, value in right.items() if name.endswith('-tip')}
    for level, parts in levels.items():
        groups = assemble(parts, fields, names, order, blade, right, ground, LEVELS[level]['share'])
        summary = write_glb(groups, placed, order, arguments, level)
        print(level, sum(item['triangles'] for item in summary.values()),
              sum(item['vertices'] for item in summary.values()), flush=True)
    layout = {'order': order, 'ground': float(ground), 'parents': {name: rig.parent_of(name) for name in order},
              'joints': {name: [float(value) for value in placed[name]] for name in order},
              'tips': {name: [float(value) for value in point] for name, point in tips.items()}}
    (arguments.build / 'skeleton.json').write_text(json.dumps(layout), encoding='utf8')


if __name__ == '__main__':
    main()
