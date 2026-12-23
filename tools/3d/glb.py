import json
import struct

import numpy as np

COMPONENT = {'float32': 5126, 'uint8': 5121, 'uint16': 5123, 'uint32': 5125}
KIND = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'}


class GlbWriter:
    def __init__(self, generator='CoachDesk tools/3d'):
        self.document = {
            'asset': {'version': '2.0', 'generator': generator}, 'scene': 0, 'scenes': [{'nodes': []}],
            'nodes': [], 'buffers': [], 'bufferViews': [], 'accessors': [],
        }
        self.binary = bytearray()

    def view(self, data):
        while len(self.binary) % 4:
            self.binary.append(0)
        self.document['bufferViews'].append({'buffer': 0, 'byteOffset': len(self.binary), 'byteLength': len(data)})
        self.binary += data
        return len(self.document['bufferViews']) - 1

    def accessor(self, values, bounds=False, normalized=False):
        values = np.ascontiguousarray(values)
        width = 1 if values.ndim == 1 else int(np.prod(values.shape[1:]))
        entry = {
            'bufferView': self.view(values.tobytes()), 'componentType': COMPONENT[values.dtype.name],
            'count': len(values), 'type': KIND[width],
        }
        if normalized:
            entry['normalized'] = True
        if bounds:
            flat = values.reshape(len(values), width)
            entry['min'] = [float(value) for value in flat.min(axis=0)]
            entry['max'] = [float(value) for value in flat.max(axis=0)]
        self.document['accessors'].append(entry)
        return len(self.document['accessors']) - 1

    def add(self, collection, item):
        self.document.setdefault(collection, []).append(item)
        return len(self.document[collection]) - 1

    def image(self, path):
        mime = 'image/webp' if path.suffix == '.webp' else 'image/png'
        return self.add('images', {'bufferView': self.view(path.read_bytes()), 'mimeType': mime, 'name': path.stem})

    def save(self, path):
        while len(self.binary) % 4:
            self.binary.append(0)
        self.document['buffers'] = [{'byteLength': len(self.binary)}]
        text = json.dumps(self.document, separators=(',', ':')).encode()
        text += b' ' * (-len(text) % 4)
        total = 12 + 8 + len(text) + 8 + len(self.binary)
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, 'wb') as handle:
            handle.write(struct.pack('<III', 0x46546C67, 2, total))
            handle.write(struct.pack('<II', len(text), 0x4E4F534A) + text)
            handle.write(struct.pack('<II', len(self.binary), 0x004E4942) + self.binary)


def add_skeleton(writer, joints, order, parent_of):
    first = len(writer.document['nodes'])
    indices = {name: first + position for position, name in enumerate(order)}
    for name in order:
        parent = parent_of(name)
        origin = joints[parent] if parent else np.zeros(3)
        writer.document['nodes'].append({
            'name': name, 'translation': [round(float(value), 6) for value in joints[name] - origin],
        })
    for name in order:
        parent = parent_of(name)
        if parent:
            writer.document['nodes'][indices[parent]].setdefault('children', []).append(indices[name])
    return indices
