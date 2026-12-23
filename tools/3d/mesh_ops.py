import numpy as np
import scipy.sparse as sparse
import trimesh
from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter
from scipy.sparse.csgraph import connected_components
from skimage.measure import marching_cubes
from trimesh.ray.ray_pyembree import RayMeshIntersector


def smoothstep(low, high, value):
    t = np.clip((value - low) / (high - low), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def face_normals(points, triangles):
    a, b, c = (points[triangles[:, i]] for i in range(3))
    return np.cross(b - a, c - a)


def vertex_normals(points, triangles):
    weighted = face_normals(points, triangles)
    normals = np.zeros_like(points)
    for corner in range(3):
        np.add.at(normals, triangles[:, corner], weighted)
    return normals / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-20)


def adjacency(count, triangles):
    edges = np.concatenate([triangles[:, [0, 1]], triangles[:, [1, 2]], triangles[:, [2, 0]]])
    edges = np.concatenate([edges, edges[:, ::-1]])
    matrix = sparse.coo_matrix((np.ones(len(edges)), (edges[:, 0], edges[:, 1])), shape=(count, count)).tocsr()
    matrix.data[:] = 1.0
    return matrix


def averaging(count, triangles):
    matrix = adjacency(count, triangles)
    degree = np.maximum(np.asarray(matrix.sum(axis=1)).ravel(), 1.0)
    return sparse.diags(1.0 / degree) @ matrix


def smooth_values(values, triangles, iterations, mask=None, strength=0.5):
    operator = averaging(len(values), triangles)
    weight = strength if mask is None else strength * mask
    if values.ndim == 2 and np.ndim(weight) == 1:
        weight = weight[:, None]
    for _ in range(iterations):
        values = values + weight * (operator @ values - values)
    return values


def taubin(points, triangles, iterations, shrink=0.5, inflate=-0.53):
    operator = averaging(len(points), triangles)
    for _ in range(iterations):
        points = points + shrink * (operator @ points - points)
        points = points + inflate * (operator @ points - points)
    return points


def compact(points, triangles, *attributes):
    used = np.unique(triangles)
    remap = np.full(len(points), -1, dtype=np.int64)
    remap[used] = np.arange(len(used))
    return (points[used], remap[triangles], *(attribute[used] for attribute in attributes))


def keep_faces(points, triangles, mask):
    return compact(points, triangles[mask])


def drop_small_components(points, triangles, fraction=0.02):
    count, labels = connected_components(adjacency(len(points), triangles), directed=False)
    if count == 1:
        return points, triangles
    areas = np.linalg.norm(face_normals(points, triangles), axis=1)
    totals = np.bincount(labels[triangles[:, 0]], weights=areas, minlength=count)
    return keep_faces(points, triangles, totals[labels[triangles[:, 0]]] > fraction * totals.max())


def slice_plane(points, triangles, origin, normal):
    mesh = trimesh.Trimesh(points, triangles, process=False)
    cut = trimesh.intersections.slice_mesh_plane(mesh, normal, origin, cap=False)
    if len(cut.faces) == 0:
        return points[:0], triangles[:0]
    cut.merge_vertices()
    return np.asarray(cut.vertices), np.asarray(cut.faces, dtype=np.int64)


def clip_by_field(points, triangles, field):
    inside = field > 0
    count = inside[triangles].sum(axis=1)
    kept = [triangles[count == 3]]
    created = {}
    extra = []

    def crossing(a, b):
        key = (min(a, b), max(a, b))
        if key not in created:
            created[key] = len(points) + len(extra)
            t = field[a] / (field[a] - field[b])
            extra.append(points[a] + t * (points[b] - points[a]))
        return created[key]

    partial = []
    for triangle in triangles[(count == 1) | (count == 2)]:
        flags = inside[triangle]
        lone = int(np.argmax(flags)) if flags.sum() == 1 else int(np.argmin(flags))
        a, b, c = (int(triangle[(lone + shift) % 3]) for shift in range(3))
        first, second = crossing(a, b), crossing(a, c)
        if flags.sum() == 1:
            partial.append((a, first, second))
        else:
            partial.append((first, b, c))
            partial.append((first, c, second))
    if partial:
        kept.append(np.array(partial, dtype=np.int64))
    if extra:
        points = np.concatenate([points, np.array(extra)])
    return compact(points, np.concatenate(kept))


def caster(points, triangles):
    return RayMeshIntersector(trimesh.Trimesh(points, triangles, process=False))


def hemisphere(count, seed=7):
    generator = np.random.default_rng(seed)
    u = (np.arange(count) + generator.random(count)) / count
    angle = np.pi * (1 + 5**0.5) * np.arange(count)
    radius = np.sqrt(u)
    return np.stack([radius * np.cos(angle), radius * np.sin(angle), np.sqrt(1 - u)], axis=1)


def openness(origins, normals, intersector, samples=48, reach=None, offset=3e-4):
    helper = np.where(np.abs(normals[:, [1]]) < 0.9, [[0.0, 1.0, 0.0]], [[1.0, 0.0, 0.0]])
    tangent = np.cross(helper, normals)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    bitangent = np.cross(normals, tangent)
    total = np.zeros(len(origins))
    for direction in hemisphere(samples):
        rays = tangent * direction[0] + bitangent * direction[1] + normals * direction[2]
        starts = origins + normals * offset
        if reach is None:
            total += ~intersector.intersects_any(starts, rays)
        else:
            locations, indices, _ = intersector.intersects_location(starts, rays, multiple_hits=False)
            occlusion = np.zeros(len(origins))
            distance = np.linalg.norm(locations - starts[indices], axis=1)
            occlusion[indices] = np.clip(1.0 - distance / reach, 0.0, 1.0)
            total += 1.0 - occlusion
    return total / samples


def thickness(points, normals, intersector, limit=0.08):
    starts = points - normals * 3e-4
    locations, indices, _ = intersector.intersects_location(starts, -normals, multiple_hits=False)
    result = np.full(len(points), limit)
    result[indices] = np.minimum(np.linalg.norm(locations - starts[indices], axis=1), limit)
    return result


def envelope(points, triangles, size, radius, inset=None):
    margin = radius + 4 * size
    low = points.min(axis=0) - margin
    shape = np.ceil((points.max(axis=0) + margin - low) / size).astype(int)
    solid = np.zeros(shape, dtype=bool)
    corners = points[triangles]
    for share in ((1, 0, 0), (0, 1, 0), (0, 0, 1), (0.5, 0.5, 0), (0, 0.5, 0.5), (0.5, 0, 0.5), (1 / 3, 1 / 3, 1 / 3)):
        cells = np.floor((np.einsum('ijk,j->ik', corners, share) - low) / size).astype(int)
        solid[tuple(cells.T)] = True
    reach = distance_transform_edt(~solid) * size
    closed = binary_fill_holes(distance_transform_edt(reach < radius) * size > radius)
    depth = (distance_transform_edt(closed) - distance_transform_edt(~closed)) * size
    surface, faces, _, _ = marching_cubes(gaussian_filter(depth.astype(np.float32), 0.9), -0.6 * size if inset is None else inset)
    surface, faces = (surface + 0.5) * size + low, faces.astype(np.int64)
    if np.einsum('ij,ij->i', face_normals(surface, faces), surface[faces].mean(axis=1) - points.mean(axis=0)).sum() < 0:
        faces = faces[:, ::-1]
    return drop_small_components(taubin(surface, faces, 6), faces, fraction=0.05)


def mirror(points, triangles):
    return points * np.array([-1.0, 1.0, 1.0]), triangles[:, ::-1]
