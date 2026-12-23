import json
import struct

import numpy as np
from scipy.spatial import cKDTree

TYPES = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
WIDTHS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class Surface:
    def __init__(self, path):
        content = path.read_bytes()
        length = struct.unpack_from('<I', content, 12)[0]
        layout = json.loads(content[20:20 + length])
        binary = content[28 + length:]

        def read(index):
            accessor = layout['accessors'][index]
            view = layout['bufferViews'][accessor['bufferView']]
            start = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
            width = WIDTHS[accessor['type']]
            kind = TYPES[accessor['componentType']]
            return np.frombuffer(binary, kind, accessor['count'] * width, start).reshape(-1, width)

        self.joints = [layout['nodes'][index]['name'] for index in layout['skins'][0]['joints']]
        points, normals, joints, weights = [], [], [], []
        for node in layout['nodes']:
            if 'mesh' not in node or node['name'] == 'passive.bones':
                continue
            attributes = layout['meshes'][node['mesh']]['primitives'][0]['attributes']
            points.append(read(attributes['POSITION']))
            normals.append(read(attributes['NORMAL']))
            joints.append(read(attributes['JOINTS_0']))
            weights.append(read(attributes['WEIGHTS_0']) / 255)
        self.points = np.concatenate(points).astype(float)
        self.normals = np.concatenate(normals).astype(float)
        self.picks = np.concatenate(joints).astype(int)
        self.weights = np.concatenate(weights).astype(float)
        self.owner = np.array([name.split('.')[0] for name in self.joints])[self.picks[:, 0]]

    def posed(self, pose, owners):
        return self.skinned(pose, owners)[0]

    def skinned(self, pose, owners):
        chosen = np.isin(self.owner, owners)
        skeleton = pose.skeleton
        turns = np.stack([pose.world[name].as_matrix() for name in self.joints])
        shifts = np.stack([pose.position[name] - turns[index] @ skeleton.rest[name]
                           for index, name in enumerate(self.joints)])
        points, normals = self.points[chosen], self.normals[chosen]
        result, facing = np.zeros_like(points), np.zeros_like(points)
        for slot in range(4):
            picks = self.picks[chosen, slot]
            moved = np.einsum('nij,nj->ni', turns[picks], points) + shifts[picks]
            result += self.weights[chosen, slot, None] * moved
            facing += self.weights[chosen, slot, None] * np.einsum('nij,nj->ni', turns[picks], normals)
        return result, facing / np.linalg.norm(facing, axis=1, keepdims=True)

    def self_contact(self, pose):
        points = self.posed(pose, REACH)
        skin, facing = self.skinned(pose, TRUNK + HEAD + ['hip-mid', 'thigh'])
        distances, nearest = cKDTree(skin).query(points, 6)
        depths = np.einsum('nki,nki->nk', skin[nearest] - points[:, None], facing[nearest])
        return float(np.where(distances[:, 0] < 0.03, np.median(depths, axis=1), 0).max())


TRUNK = ['pelvis', 'spine-lower', 'spine-middle', 'spine-upper', 'chest', 'scapula', 'clavicle']
LEGS = ['pelvis', 'hip-mid', 'thigh', 'knee-mid', 'shin', 'spine-lower', 'spine-middle', 'spine-upper', 'chest']
HEAD = ['head']
REACH = ['forearm', 'radius', 'hand'] + [f'{name}-{index}' for name in ('thumb', 'index', 'middle', 'ring', 'pinky')
                                         for index in (1, 2, 3)]
