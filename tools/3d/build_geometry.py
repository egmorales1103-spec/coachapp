import argparse
import re
import zlib
from pathlib import Path

import numpy as np
import trimesh
from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter
from scipy.spatial import ConvexHull, cKDTree
from skimage.measure import marching_cubes

import anatomy
import mesh_ops as ops

WRIST_ORIGIN = np.array([-0.247, 0.838, 0.106])
WRIST_AXIS = np.array([-0.16, -0.955, 0.25]) / np.linalg.norm([-0.16, -0.955, 0.25])
ANKLE_ORIGIN = np.array([-0.08, 0.088, 0.05])
ANKLE_AXIS = np.array([0.0, -1.0, 0.0])
NECK_ORIGIN = np.array([0.0, 1.447, 0.09])
NECK_AXIS = np.array([0.0, 0.985, 0.17]) / np.linalg.norm([0.0, 0.985, 0.17])
GLOVE_OVERLAP = 0.022
CUFF_COVER = 0.002
INSERTING = ('right latissimus dorsi', 'right teres major', 'clavicular part of right pectoralis major',
             'sternocostal part of right pectoralis major', 'abdominal part of right pectoralis major')

MUSCLE = np.array([0.470, 0.175, 0.150])
MUSCLE_DARK = np.array([0.245, 0.070, 0.062])
TENDON = np.array([0.665, 0.575, 0.485])
BONE = np.array([0.69, 0.635, 0.54])
CARTILAGE = np.array([0.66, 0.66, 0.62])
SKIN = np.array([0.285, 0.25, 0.235])
FASCIA = np.array([0.43, 0.27, 0.235])
CAPSULE_COLOR = TENDON * 0.45 + FASCIA * 0.5

SHEETS = {
    'right external oblique', 'right latissimus dorsi', 'ascending part of right trapezius',
    'transverse part of right trapezius', 'descending part of right trapezius', 'right serratus anterior',
    'external intercostal muscle', 'right internal oblique',
}


class Library:
    def __init__(self, source):
        self.source = source
        self.identifiers = {}
        for line in (source / 'selection.tsv').read_text(encoding='utf8').splitlines():
            identifier, name = line.split('\t')
            self.identifiers.setdefault(name, identifier)

    def load(self, name):
        data = np.load(self.source / 'npz' / f'{self.identifiers[name]}.npz')
        return data['points'].astype(np.float64), data['triangles'].astype(np.int64)

    def bones(self):
        return [name for name in self.identifiers if anatomy.is_bone(name) and ' left ' not in f' {name} ']


def trim_to_gloves(points, triangles):
    for origin, axis, region, overlap in (
        (WRIST_ORIGIN, WRIST_AXIS, lambda p: p[:, 0] < -0.17, CUFF_COVER),
        (ANKLE_ORIGIN, ANKLE_AXIS, lambda p: p[:, 1] < 0.3, GLOVE_OVERLAP),
    ):
        if region(points).any():
            limit = origin + axis * overlap
            centers = points[triangles].mean(axis=1)
            outside = ((centers - limit) @ axis > 0) & region(centers)
            points, triangles = ops.keep_faces(points, triangles, ~outside)
    return points, triangles


def rectus_edge(library):
    points, _ = library.load('right rectus abdominis')
    heights = np.arange(0.83, 1.2, 0.01)
    edges = [points[np.abs(points[:, 1] - height) < 0.006][:, 0].min() for height in heights]
    return heights, np.convolve(np.pad(edges, 2, mode='edge'), np.ones(5) / 5, mode='valid')


def open_rectus_window(points, triangles, library):
    heights, edges = rectus_edge(library)
    lateral = np.interp(points[:, 1], heights, edges) + 0.003 - points[:, 0]
    above = np.minimum(points[:, 1] - 1.185, -0.074 - points[:, 0])
    field = np.maximum(np.maximum(lateral, above), np.maximum(0.12 - points[:, 2], 0.80 - points[:, 1]))
    points, triangles = ops.clip_by_field(points, triangles, field)
    rectus, rectus_triangles = library.load('right rectus abdominis')
    normals = ops.vertex_normals(rectus, rectus_triangles)
    front = normals[:, 2] > 0.2
    tree = cKDTree(rectus[front])
    distance, index = tree.query(points)
    limit = np.interp(points[:, 1], heights, edges) + 0.002
    taper = ops.smoothstep(0.014, 0.0, limit - points[:, 0]) * (points[:, 2] > 0.12) * (distance < 0.02)
    target = rectus[front][index] + normals[front][index] * 0.0006
    points = points.copy()
    points[:, 2] += taper * (target[:, 2] - points[:, 2]) * 0.85
    return points, triangles


def end_factor(points, span):
    center = points.mean(axis=0)
    axis = np.linalg.svd(points[:: max(1, len(points) // 5000)] - center, full_matrices=False)[2][0]
    along = (points - center) @ axis
    low, high = np.percentile(along, [0.5, 99.5])
    unit = (along - low) / (high - low)
    return ops.smoothstep(span, 0.0, np.minimum(unit, 1.0 - unit))


def tendon_amount(name, points, normals, triangles):
    x, y, z = points.T
    if name == 'right latissimus dorsi':
        reach = 0.018 + 0.062 * ops.smoothstep(1.09, 0.91, y)
        return np.maximum(ops.smoothstep(reach + 0.012, reach - 0.012, -x), 0.9 * end_factor(points, 0.0001))
    if name == 'right external oblique':
        return np.maximum(
            0.85 * ops.smoothstep(-0.098, -0.084, x) * (z > 0.13),
            0.9 * ops.smoothstep(0.025, 0.0, y - (0.875 - 0.75 * (x + 0.075))) * (z > 0.1),
        )
    if name == 'ascending part of right trapezius':
        return np.maximum(ops.smoothstep(0.016, 0.004, -x), ops.smoothstep(1.115, 1.075, y))
    if name in ('transverse part of right trapezius', 'descending part of right trapezius'):
        nuchal = 0.010 + 0.024 * np.exp(-(((y - 1.375) / 0.028) ** 2))
        return ops.smoothstep(nuchal + 0.008, nuchal - 0.004, -x)
    if name == 'right rectus abdominis':
        return np.zeros(len(points))
    if name == 'right gluteus maximus':
        return 0.8 * ops.smoothstep(0.030, 0.012, -x) * (y > 0.74)
    if name in SHEETS:
        return 0.35 * end_factor(points, 0.05)
    depth = ops.thickness(points, normals, ops.caster(points, triangles))
    depth = ops.smooth_values(depth, triangles, 40)
    slender = ops.smoothstep(0.0085, 0.0035, depth)
    ends = end_factor(points, 0.34)
    return np.clip(np.maximum(slender * ops.smoothstep(0.05, 0.5, ends), 0.75 * end_factor(points, 0.06)), 0, 1)


def relief(points, triangles, scale):
    smooth = ops.smooth_values(points, triangles, scale)
    normals = ops.vertex_normals(smooth, triangles)
    return np.einsum('ij,ij->i', points - smooth, normals)


def muscle_color(name, points, triangles, tint):
    normals = ops.vertex_normals(points, triangles)
    tendon = tendon_amount(name, points, normals, triangles)
    if name == 'right rectus abdominis':
        depth = relief(points, triangles, 400)
        tendon = 0.75 * ops.smoothstep(-0.0008, -0.0028, depth) * (normals[:, 2] > 0.1)
    fine = relief(points, triangles, 14)
    spread = np.percentile(np.abs(fine), 90) + 1e-9
    groove = np.clip(-fine / spread, 0, 1)
    ridge = np.clip(fine / spread, 0, 1)
    seed = zlib.crc32(name.encode())
    variation = 1.0 + ((seed % 100) / 100.0 - 0.5) * 0.14 + tint
    base = MUSCLE * variation
    color = base + (MUSCLE_DARK - base) * (0.62 * groove)[:, None]
    color = color + (TENDON - color) * (0.20 * ridge)[:, None]
    pale = TENDON * (1.0 - 0.22 * groove)[:, None]
    return color + (pale - color) * tendon[:, None], tendon


def sink_insertion(library, points):
    bone, _ = library.load('right humerus')
    shaft = bone[bone[:, 1] < 1.33]
    distance, nearest = cKDTree(shaft).query(points)
    amount = ops.smoothstep(0.028, 0.008, distance) * ops.smoothstep(1.335, 1.315, points[:, 1])
    return points + (shaft[nearest] - points) * (0.92 * amount)[:, None]


def load_muscle(library, name):
    points, triangles = ops.drop_small_components(*library.load(name))
    points, triangles = trim_to_gloves(points, triangles)
    if name in ('right external oblique', 'right internal oblique'):
        points, triangles = open_rectus_window(points, triangles, library)
        points, triangles = ops.drop_small_components(points, triangles)
    if name in INSERTING:
        points = sink_insertion(library, points)
    if name == 'external intercostal muscle':
        centers = points[triangles].mean(axis=1)
        points, triangles = ops.keep_faces(points, triangles, centers[:, 0] < 0.001)
    return points, triangles


def neutral_face(points, triangles):
    x, y, z = points.T
    mask = ops.smoothstep(0.100, 0.150, z) * ops.smoothstep(1.436, 1.462, y) * ops.smoothstep(1.606, 1.55, y)
    mask *= ops.smoothstep(0.078, 0.040, np.abs(x))
    softened = ops.smooth_values(points, triangles, 120, mask=mask, strength=0.6)
    return ops.smooth_values(softened, triangles, 14)


def tuck_edge(points, triangles, origin, axis, width, depth):
    normals = ops.smooth_values(ops.vertex_normals(points, triangles), triangles, 20)
    distance = (points - origin) @ axis
    amount = ops.smoothstep(width, 0.0, distance)
    return points - normals * (depth * amount)[:, None]


def outer_shell(points, triangles, intersector):
    normals = ops.vertex_normals(points, triangles)
    visible = ops.openness(points, normals, intersector, samples=24) > 0.02
    keep = visible[triangles].any(axis=1)
    return ops.drop_small_components(*ops.keep_faces(points, triangles, keep), fraction=0.2)


def wrist_stations(points, start, end):
    along = (points - WRIST_ORIGIN) @ WRIST_AXIS
    near = (along > start) & (along < end) & (points[:, 0] < -0.17)
    return points[near]


def ring_profile(points, center, side, front, sectors=48, harmonics=3, lift=0.0030):
    offset = points - center
    x, y = offset @ side, offset @ front
    sector = np.floor((np.arctan2(y, x) / (2 * np.pi) % 1) * sectors).astype(int)
    reach = np.zeros(sectors)
    np.maximum.at(reach, sector, np.hypot(x, y))
    known = np.flatnonzero(reach)
    reach = np.interp(np.arange(sectors), known, reach[known], period=sectors)
    spectrum = np.fft.rfft(reach)
    spectrum[harmonics + 1:] = 0
    smooth = np.fft.irfft(spectrum, sectors)
    return smooth + np.minimum((reach - smooth).max(), lift)


def wrist_cuff(library, hand, names):
    side = np.cross(WRIST_AXIS, [0.0, 0.0, 1.0])
    side /= np.linalg.norm(side)
    front = np.cross(WRIST_AXIS, side)
    tissue = np.concatenate([library.load(name)[0] for name in names])
    upper = wrist_stations(tissue, -0.024, -0.004)
    high_center = upper.mean(axis=0)
    high = ring_profile(upper, high_center, side, front) + 0.0014
    angles = (np.arange(len(high)) + 0.5) / len(high) * 2 * np.pi
    spokes = np.cos(angles)[:, None] * side + np.sin(angles)[:, None] * front
    lip = [(-0.0120, -0.0070), (-0.0165, -0.0030), (-0.0180, -0.0012), (-0.0184, 0.0002), (-0.0176, 0.0010)]
    body = [(station, 0.0012) for station in np.linspace(-0.0155, 0.0170, 14)]
    points, faces, count = [], [], len(angles)
    for station, swell in [*lip, *body, (0.0190, 0.0004), (0.0205, -0.0014), (0.0220, -0.0040)]:
        share = ops.smoothstep(-0.018, 0.012, station)
        lower = wrist_stations(hand, max(station, 0.004) - 0.0025, max(station, 0.004) + 0.0025)
        low_center = lower.mean(axis=0)
        low = ring_profile(lower, low_center, side, front, harmonics=8, lift=0.0008)
        center = WRIST_ORIGIN + WRIST_AXIS * station
        shift = high_center * (1 - share) + low_center * share - WRIST_ORIGIN
        center = center + shift - (shift @ WRIST_AXIS) * WRIST_AXIS
        points.append(center + spokes * (high * (1 - share) + low * share + swell)[:, None])
    for ring in range(len(points) - 1):
        here = ring * count + np.arange(count)
        beside = ring * count + (np.arange(count) + 1) % count
        faces += [np.stack([here, beside, here + count], axis=1), np.stack([beside, beside + count, here + count], axis=1)]
    points, faces = np.concatenate(points), np.concatenate(faces)
    outward = points - WRIST_ORIGIN
    outward -= (outward @ WRIST_AXIS)[:, None] * WRIST_AXIS
    if (ops.vertex_normals(points, faces) * outward)[8 * count:12 * count].sum() < 0:
        faces = faces[:, ::-1]
    return points, faces


def skin_parts(library):
    points, triangles = library.load('skin')
    intersector = ops.caster(points, triangles)
    regions = {
        'head': (NECK_ORIGIN, NECK_AXIS, points[:, 1] > 1.38, 0.013, 0.0055),
        'hand': (WRIST_ORIGIN, WRIST_AXIS, points[:, 0] < -0.19, 0.014, 0.0045),
        'foot': (ANKLE_ORIGIN, ANKLE_AXIS, (points[:, 1] < 0.12) & (points[:, 0] < 0), 0.014, 0.005),
    }
    result = {}
    for region, (origin, axis, near, width, depth) in regions.items():
        part, faces = ops.keep_faces(points, triangles, near[triangles].all(axis=1))
        part, faces = ops.slice_plane(part, faces, origin, axis)
        part, faces = outer_shell(part, faces, intersector)
        if region == 'head':
            repaired = trimesh.Trimesh(part, faces, process=False)
            trimesh.repair.fill_holes(repaired)
            part, faces = np.asarray(repaired.vertices), np.asarray(repaired.faces, dtype=np.int64)
            part = neutral_face(part, faces)
        part = ops.taubin(part, faces, 4)
        part = tuck_edge(part, faces, origin, axis, width, depth)
        if region == 'head':
            ears, ear_faces = library.load('ear')
            faces = np.concatenate([faces, ear_faces + len(part)])
            part = np.concatenate([part, ops.taubin(ears, ear_faces, 6)])
        result[region] = (part, faces)
    return result


ARM_PART = re.compile(
    r'biceps brachii|triceps|brachialis|brachioradialis|carpi|digitorum superficialis|digitorum profundus|pollicis'
    r'|pronator|supinator|anconeus|extensor digitorum$|digiti minimi|extensor indicis|palmaris|humerus|radius$|ulna$'
)


def voxelize(library, names, low, shape, size):
    solid = np.zeros(shape, dtype=bool)
    for name in names:
        points, triangles = library.load(name)
        points, triangles = trim_to_gloves(points, triangles)
        if len(triangles) == 0:
            continue
        samples = np.concatenate([points, points[triangles].mean(axis=1)])
        if name in MIDLINE:
            samples = np.concatenate([samples, samples * [-1, 1, 1]])
        index = np.floor((samples - low) / size).astype(int)
        inside = ((index >= 0) & (index < shape)).all(axis=1)
        solid[tuple(index[inside].T)] = True
    return solid


MIDLINE = {'linea alba'}


def deep_fascia(library, names, radius, inset, single_side, size=0.0025):
    low = np.array([-0.34, 0.03, -0.06])
    half = int(round(0.34 / size))
    shape = np.array([half, int(1.49 / size), int(0.31 / size)])
    solid = voxelize(library, names, low, shape, size)
    solid = np.concatenate([solid, solid[::-1]], axis=0)
    solid = np.pad(solid, 1)
    reach = distance_transform_edt(~solid) * size
    closed = distance_transform_edt(reach < radius) * size > radius
    torso_floor = int((0.885 - low[1]) / size)
    closed[:, torso_floor:] |= (distance_transform_edt(reach < 0.032) * size > 0.032)[:, torso_floor:]
    leg_top = int((0.752 - low[1]) / size)
    leg = solid[:, :leg_top + 8].copy()
    leg[half + 1:] = False
    leg = distance_transform_edt(distance_transform_edt(~leg) * size < radius) * size > radius
    closed[:, :leg_top] = (leg | leg[::-1])[:, :leg_top]
    closed = binary_fill_holes(closed)
    depth = (distance_transform_edt(closed) - distance_transform_edt(~closed)) * size
    field = gaussian_filter(depth.astype(np.float32), 1.4)
    points, triangles, _, _ = marching_cubes(field, inset)
    points = (points - 0.5) * size + low
    triangles = triangles.astype(np.int64)
    centers = points[triangles].mean(axis=1)
    if single_side:
        points, triangles = ops.keep_faces(points, triangles, centers[:, 0] < 0)
        centers = points[triangles].mean(axis=1)
    volume = np.einsum('ij,ij->i', ops.face_normals(points, triangles), centers).sum()
    if volume < 0:
        triangles = triangles[:, ::-1]
    points, triangles = ops.drop_small_components(points, triangles, fraction=0.05)
    points = ops.smooth_values(points, triangles, 10)
    return sink_below_muscles(library, names, points, triangles, inset), triangles


def pelvic_cover(library, size=0.002, swell=0.0025):
    hip, _ = library.load('right hip bone')
    sacrum, _ = library.load('sacrum')
    rim = hip[(hip[:, 1] < 0.800) & (hip[:, 0] > -0.052)]
    front = hip[(hip[:, 1] < 0.826) & (hip[:, 0] > -0.022) & (hip[:, 2] > 0.095)]
    corners = np.concatenate([rim, rim * [-1, 1, 1], front, front * [-1, 1, 1], sacrum[sacrum[:, 1] < 0.850]])
    planes = ConvexHull(corners).equations
    low = corners.min(axis=0) - 0.02
    shape = np.ceil((corners.max(axis=0) + 0.02 - low) / size).astype(int)
    grid = np.stack(np.meshgrid(*[np.arange(count) * size for count in shape], indexing='ij'), axis=-1) + low
    outside = (grid @ planes[:, :3].T + planes[:, 3]).max(axis=-1)
    points, triangles, _, _ = marching_cubes(gaussian_filter(outside, 2.5), swell)
    points, triangles = points * size + low, triangles.astype(np.int64)
    if np.einsum('ij,ij->i', ops.face_normals(points, triangles), points[triangles].mean(axis=1) - points.mean(axis=0)).sum() < 0:
        triangles = triangles[:, ::-1]
    return ops.smooth_values(points, triangles, 8), triangles


KNEE_HEIGHTS = (0.345, 0.462)
KNEE_SHAPE = ('right femur', 'right tibia', 'right sartorius', 'right gracilis', 'right semitendinosus',
              'right semimembranosus')


def knee_capsule(library, size=0.0012, radius=0.016, inset=0.0016):
    pieces, faces, offset = [], [], 0
    for name in KNEE_SHAPE:
        points, triangles = library.load(name)
        near = (points[:, 1] > KNEE_HEIGHTS[0]) & (points[:, 1] < KNEE_HEIGHTS[1])
        points, triangles = ops.keep_faces(points, triangles, near[triangles].all(axis=1))
        pieces.append(points)
        faces.append(triangles + offset)
        offset += len(points)
    points, triangles = ops.envelope(np.concatenate(pieces), np.concatenate(faces), size, radius, inset)
    points = ops.smooth_values(points, triangles, 12)
    normals = ops.smooth_values(ops.vertex_normals(points, triangles), triangles, 8)
    dive = 0.009 * ops.smoothstep(0.432, 0.452, points[:, 1]) + 0.006 * ops.smoothstep(0.366, 0.350, points[:, 1])
    return points - normals * dive[:, None], triangles


def sink_below_muscles(library, names, points, triangles, inset, reach=0.03, deepest=0.014):
    pieces, faces, offset = [], [], 0
    for name in names:
        source, connections = load_muscle(library, name)
        for side in (1.0, -1.0):
            pieces.append(source * [side, 1, 1])
            faces.append(connections + offset)
            offset += len(source)
    surface = ops.caster(np.concatenate(pieces), np.concatenate(faces))
    for _ in range(4):
        normals = ops.smooth_values(ops.vertex_normals(points, triangles), triangles, 6)
        normals /= np.linalg.norm(normals, axis=1, keepdims=True)
        starts = points + normals * reach
        hits, rays, _ = surface.intersects_location(starts, -normals, multiple_hits=False)
        push = np.zeros(len(points))
        push[rays] = np.linalg.norm(hits - starts[rays], axis=1) - reach + inset
        push = np.where(push > deepest, 0.0, np.clip(push, 0.0, deepest))
        spread = ops.smooth_values(push, triangles, 6)
        points = points - normals * np.maximum(push, spread)[:, None]
        points = ops.smooth_values(points, triangles, 2)
    return points


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--only', default='')
    arguments = parser.parse_args()
    library = Library(arguments.source)
    output = arguments.output
    output.mkdir(parents=True, exist_ok=True)

    def save(node, name, points, triangles, colors, tendon=None, central=False):
        colors = np.clip(colors, 0, 1)
        amount = np.zeros(len(points)) if tendon is None else tendon
        np.savez(
            output / f'{node}__{name.replace(" ", "_")}.npz', node=node, name=name, central=central,
            points=points.astype(np.float32), triangles=triangles.astype(np.int32),
            colors=colors.astype(np.float32), tendon=amount.astype(np.float32),
        )
        print(node, name, len(triangles), flush=True)

    def wanted(name):
        return arguments.only in name

    groups = dict(anatomy.SELECTABLE)
    groups['obliques'] = [*groups['obliques'], 'right internal oblique']
    groups['passive.muscles'] = anatomy.PASSIVE_MUSCLES
    for node, names in groups.items():
        for name in filter(wanted, names):
            points, triangles = load_muscle(library, name)
            if len(triangles) == 0:
                continue
            tint = -0.10 if node == 'passive.muscles' else 0.0
            colors, tendon = muscle_color(name, points, triangles, tint)
            save(node, name, points, triangles, colors, tendon)

    for name in filter(wanted, anatomy.PASSIVE_TENDONS):
        points, triangles = ops.drop_small_components(*library.load(name))
        points, triangles = trim_to_gloves(points, triangles)
        fine = relief(points, triangles, 14)
        shade = np.clip(1 + 0.12 * fine / (np.percentile(np.abs(fine), 90) + 1e-9), 0.8, 1.1)
        base = TENDON * (0.9 if name == 'right iliotibial tract' else 1.0)
        save('passive.tendons', name, points, triangles, base * shade[:, None], central=name == 'linea alba')

    hidden_bone = ('phalanx', 'metacarpal', 'metatarsal', 'cuneiform', 'navicular', 'cuboid', 'tooth', 'sesamoid')
    skull = ('mandible', 'maxilla', 'vomer', 'ethmoid', 'concha', 'sphenoid', 'palatine', 'lacrimal', 'nasal bone',
             'zygomatic', 'frontal bone', 'parietal bone', 'temporal bone', 'occipital bone', 'calcaneus', 'talus',
             'scaphoid', 'lunate', 'triquetral', 'pisiform', 'trapezium', 'trapezoid', 'capitate', 'hamate')
    for name in filter(wanted, library.bones()):
        if any(word in name for word in hidden_bone + skull):
            continue
        points, triangles = ops.drop_small_components(*library.load(name))
        points, triangles = trim_to_gloves(points, triangles)
        points = ops.smooth_values(points, triangles, 3)
        soft = 'cartilage' in name or 'disk' in name
        shade = np.clip(1 + 40 * relief(points, triangles, 30) / 0.01 * 0.1, 0.75, 1.1)
        central = 'right' not in name
        colors = np.tile(CARTILAGE if soft else BONE, (len(points), 1))
        if name in KNEE_SHAPE:
            wrapped = ops.smoothstep(KNEE_HEIGHTS[0], 0.375, points[:, 1])[:, None]
            colors = colors + (CAPSULE_COLOR - colors) * wrapped * ops.smoothstep(0.490, 0.450, points[:, 1])[:, None]
        save('passive.bones', name, points, triangles, colors * shade[:, None], central=central)

    if wanted('skin'):
        regions = skin_parts(library)
        forearm = [name for name in anatomy.SELECTABLE['forearm-flexors'] + anatomy.SELECTABLE['forearm-extensors']]
        regions['wrist cuff'] = wrist_cuff(library, regions['hand'][0], [*forearm, 'right radius', 'right ulna'])
        for region, (points, triangles) in regions.items():
            save('passive.skin', region, points, triangles, np.tile(SKIN, (len(points), 1)), central=region == 'head')
    if wanted('pelvic cover'):
        points, triangles = pelvic_cover(library)
        save('passive.fascia', 'pelvic cover', points, triangles, np.tile(FASCIA, (len(points), 1)), central=True)
    if wanted('knee capsule'):
        points, triangles = knee_capsule(library)
        save('passive.fascia', 'right knee capsule', points, triangles, np.tile(CAPSULE_COLOR, (len(points), 1)))
    if wanted('fascia'):
        muscles = [name for names in anatomy.SELECTABLE.values() for name in names] + anatomy.PASSIVE_MUSCLES
        names = [*muscles, 'right internal oblique', 'linea alba', *library.bones()]
        arm = [name for name in names if ARM_PART.search(name) and 'femoris' not in name]
        for label, chosen, radius in (('arm', arm, 0.010), ('trunk', sorted(set(names) - set(arm)), 0.016)):
            points, triangles = deep_fascia(library, chosen, radius, 0.0055, label == 'arm')
            save('passive.fascia', f'{label} fascia', points, triangles, np.tile(FASCIA, (len(points), 1)), central=label == 'trunk')


if __name__ == '__main__':
    main()
