import argparse
from pathlib import Path

import numpy as np

from glb import GlbWriter

MATERIALS = {
    'steel': ([0.62, 0.63, 0.65, 1], 1.0, 0.28),
    'knurl': ([0.36, 0.365, 0.38, 1], 1.0, 0.52),
    'rubber': ([0.022, 0.022, 0.024, 1], 0.0, 0.62),
    'rubber-face': ([0.038, 0.038, 0.041, 1], 0.0, 0.5),
    'accent': ([0.42, 0.40, 0.36, 1], 0.0, 0.45),
    'frame': ([0.03, 0.031, 0.034, 1], 0.55, 0.42),
    'upholstery': ([0.025, 0.025, 0.028, 1], 0.0, 0.55),
    'mat': ([0.05, 0.055, 0.065, 1], 0.0, 0.85),
}


def lathe(profile, segments=64, smooth_angle=30):
    profile = np.array(profile, dtype=float)
    points, normals, faces = [], [], []
    angles = np.linspace(0, 2 * np.pi, segments + 1)
    steps = np.diff(profile, axis=0)
    slopes = np.stack([-steps[:, 1], steps[:, 0]], axis=1)
    slopes /= np.maximum(np.linalg.norm(slopes, axis=1, keepdims=True), 1e-12)
    limit = np.cos(np.radians(smooth_angle))
    for index in range(len(steps)):
        ends = []
        for end, neighbour in ((index, index - 1), (index + 1, index + 1)):
            normal = slopes[index]
            if 0 <= neighbour < len(slopes) and slopes[index] @ slopes[neighbour] > limit:
                normal = slopes[index] + slopes[neighbour]
                normal = normal / np.linalg.norm(normal)
            ends.append((profile[end], normal))
        base = sum(len(item) for item in points)
        for (along, radius), (axial, radial) in ends:
            points.append(np.stack([np.full_like(angles, along), radius * np.cos(angles), radius * np.sin(angles)], 1))
            normals.append(np.stack([np.full_like(angles, axial), radial * np.cos(angles), radial * np.sin(angles)], 1))
        count = segments + 1
        ring = np.arange(segments)
        faces.append(np.stack([base + ring, base + count + ring, base + ring + 1], 1))
        faces.append(np.stack([base + ring + 1, base + count + ring, base + count + ring + 1], 1))
    points, normals, faces = np.concatenate(points), np.concatenate(normals), np.concatenate(faces)
    return orient(points, normals, faces)


def orient(points, normals, faces):
    corners = points[faces]
    flat = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    faces = faces[np.linalg.norm(flat, axis=1) > 1e-14]
    corners = points[faces]
    flat = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    wrong = np.einsum('ij,ij->i', flat, normals[faces].mean(axis=1)) < 0
    faces[wrong] = faces[wrong][:, ::-1]
    return points, normals, faces


def rounded_box(size, radius, segments=5):
    half = np.array(size) / 2 - radius
    lattice = np.linspace(-1, 1, segments * 2)
    points, normals, faces = [], [], []
    for face in range(3):
        for sign in (-1, 1):
            u, v = np.meshgrid(lattice, lattice, indexing='ij')
            cube = np.zeros((*u.shape, 3))
            cube[..., face] = sign
            cube[..., (face + 1) % 3], cube[..., (face + 2) % 3] = u, v
            direction = np.tan(cube * np.pi / 4)
            direction /= np.linalg.norm(direction, axis=-1, keepdims=True)
            center = np.sign(cube) * half
            base = sum(len(item) for item in points)
            points.append((center + direction * radius).reshape(-1, 3))
            normals.append(direction.reshape(-1, 3))
            count = len(lattice)
            rows, columns = np.meshgrid(np.arange(count - 1), np.arange(count - 1), indexing='ij')
            corner = (base + rows * count + columns).ravel()
            faces.append(np.stack([corner, corner + count, corner + 1], 1))
            faces.append(np.stack([corner + 1, corner + count, corner + count + 1], 1))
    return orient(np.concatenate(points), np.concatenate(normals), np.concatenate(faces))


def moved(shape, offset=(0, 0, 0), turn=None):
    points, normals, faces = shape
    if turn is not None:
        points, normals = points @ turn.T, normals @ turn.T
    return points + np.array(offset, dtype=float), normals, faces


def turned(axis, degrees):
    from scipy.spatial.transform import Rotation

    return Rotation.from_rotvec(np.array(axis, dtype=float) * np.radians(degrees)).as_matrix()


def flipped(shape):
    points, normals, faces = shape
    return points * [-1, 1, 1], normals * [-1, 1, 1], faces[:, ::-1]


def plate(inner, thickness, radius):
    half = thickness / 2
    lip = 0.004
    ring = radius - 0.030
    return [
        ('rubber', lathe([
            (inner - half, ring), (inner - half, radius - lip), (inner - half + lip, radius),
            (inner + half - lip, radius), (inner + half, radius - lip), (inner + half, ring)], 96)),
        ('rubber-face', lathe([
            (inner - half + 0.001, 0.058), (inner - half + 0.001, 0.076), (inner - half + 0.005, 0.082),
            (inner - half + 0.005, ring - 0.007), (inner - half, ring)], 96)),
        ('rubber-face', lathe([
            (inner + half, ring), (inner + half - 0.005, ring - 0.007), (inner + half - 0.005, 0.082),
            (inner + half - 0.001, 0.076), (inner + half - 0.001, 0.058)], 96)),
        ('accent', lathe([
            (inner + half - 0.0046, ring - 0.030), (inner + half - 0.0038, ring - 0.032),
            (inner + half - 0.0038, ring - 0.037), (inner + half - 0.0046, ring - 0.039)], 96)),
        ('steel', lathe([(inner - half - 0.0005, 0.0262), (inner - half - 0.0005, 0.056), (inner - half + 0.001, 0.058)], 64)),
        ('steel', lathe([(inner + half - 0.001, 0.058), (inner + half + 0.0005, 0.056), (inner + half + 0.0005, 0.0262)], 64)),
    ]


def barbell():
    shapes = [
        ('steel', lathe([(-0.16, 0.0140), (0.16, 0.0140)], 32)),
        ('steel', lathe([(0.60, 0.0140), (0.66, 0.0140)], 32)),
        ('knurl', lathe([(0.16, 0.0140), (0.161, 0.0143), (0.409, 0.0143), (0.410, 0.0136), (0.415, 0.0136),
                         (0.416, 0.0143), (0.599, 0.0143), (0.60, 0.0140)], 32)),
        ('steel', lathe([(0.655, 0.0140), (0.655, 0.034), (0.658, 0.0375), (0.682, 0.0375), (0.685, 0.034),
                         (0.685, 0.0250), (1.096, 0.0250), (1.100, 0.0225), (1.100, 0.012), (1.098, 0.010), (1.098, 0)], 48)),
        *plate(0.7075, 0.044, 0.225),
        ('frame', lathe([(0.7315, 0.0252), (0.7315, 0.040), (0.734, 0.0425), (0.756, 0.0425), (0.7585, 0.040),
                         (0.7585, 0.0252)], 48)),
        ('accent', moved(rounded_box((0.014, 0.022, 0.034), 0.004), (0.745, 0.046, 0))),
    ]
    mirrored = [(name, flipped(shape)) for name, shape in shapes[1:]]
    return shapes + mirrored


def dumbbell():
    shapes = [
        ('steel', lathe([(-0.066, 0.0145), (-0.05, 0.0150), (0, 0.0165), (0.05, 0.0150), (0.066, 0.0145)], 32)),
    ]
    head = [
        ('rubber', lathe([(0.066, 0.0145), (0.066, 0.040), (0.070, 0.0475), (0.078, 0.052), (0.122, 0.052),
                          (0.130, 0.0475), (0.134, 0.040)], 48)),
        ('rubber-face', lathe([(0.134, 0.040), (0.132, 0.036), (0.132, 0)], 48)),
        ('accent', lathe([(0.099, 0.0521), (0.0995, 0.0526), (0.1045, 0.0526), (0.105, 0.0521)], 48)),
    ]
    return shapes + head + [(name, flipped(shape)) for name, shape in head]


def bench():
    shapes = [
        ('upholstery', moved(rounded_box((0.29, 0.085, 1.22), 0.028, 7), (0, 0.3875, 0))),
        ('frame', moved(rounded_box((0.06, 0.06, 1.06), 0.006), (0, 0.315, 0))),
    ]
    for end in (-0.45, 0.45):
        shapes.append(('frame', moved(rounded_box((0.06, 0.27, 0.06), 0.006), (0, 0.165, end))))
        shapes.append(('frame', moved(rounded_box((0.46, 0.045, 0.06), 0.006), (0, 0.0265, end))))
        for side in (-0.215, 0.215):
            shapes.append(('rubber', moved(rounded_box((0.04, 0.052, 0.068), 0.008), (side, 0.026, end))))
    return shapes


def pullup_bar():
    shapes = [
        ('steel', moved(lathe([(-0.62, 0.0150), (0.62, 0.0150)], 32), (0, 2.12, 0))),
    ]
    for side in (-0.64, 0.64):
        shapes.append(('frame', moved(rounded_box((0.06, 2.22, 0.06), 0.006), (side, 1.11, 0))))
        shapes.append(('frame', moved(rounded_box((0.06, 0.05, 1.1), 0.006), (side, 0.025, 0))))
        for lean in (-1, 1):
            shapes.append(('frame', moved(rounded_box((0.045, 0.62, 0.045), 0.006), (side, 0.25, lean * 0.24),
                                          turned((1, 0, 0), -lean * 42))))
    return shapes


def mat():
    return [('mat', moved(rounded_box((0.64, 0.012, 1.83), 0.005), (0, 0.006, 0)))]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    arguments = parser.parse_args()
    writer = GlbWriter()
    materials = {name: writer.add('materials', {
        'name': name, 'pbrMetallicRoughness': {'baseColorFactor': color, 'metallicFactor': metal, 'roughnessFactor': rough},
    }) for name, (color, metal, rough) in MATERIALS.items()}
    models = {'barbell': barbell(), 'dumbbell': dumbbell(), 'bench': bench(), 'pullup-bar': pullup_bar(), 'mat': mat()}
    for name, shapes in models.items():
        primitives = []
        for material in dict.fromkeys(label for label, _ in shapes):
            chosen = [shape for label, shape in shapes if label == material]
            offsets = np.cumsum([0, *[len(shape[0]) for shape in chosen]])
            points = np.concatenate([shape[0] for shape in chosen]).astype(np.float32)
            normals = np.concatenate([shape[1] for shape in chosen]).astype(np.float32)
            faces = np.concatenate([shape[2] + offset for shape, offset in zip(chosen, offsets)]).astype(np.uint32)
            primitives.append({
                'attributes': {'POSITION': writer.accessor(points, bounds=True), 'NORMAL': writer.accessor(normals)},
                'indices': writer.accessor(faces.reshape(-1)), 'material': materials[material],
            })
        mesh = writer.add('meshes', {'name': name, 'primitives': primitives})
        shape = writer.add('nodes', {'name': f'{name}.mesh', 'mesh': mesh})
        writer.document['scenes'][0]['nodes'].append(writer.add('nodes', {'name': name, 'children': [shape]}))
    writer.save(arguments.output)


if __name__ == '__main__':
    main()
