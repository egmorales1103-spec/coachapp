import argparse
from pathlib import Path

import numpy as np
from PIL import Image

LEVELS = {'high': (4096, 38, 58), 'medium': (2048, 42, 60), 'low': (1024, 50, 64)}
LUMA = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
SATURATION = 0.50
BRIGHTNESS = 0.86
WARMTH = np.array([1.03, 0.985, 0.985], dtype=np.float32)


def grade(color):
    gray = (color @ LUMA)[..., None]
    return (gray + (color - gray) * SATURATION) * BRIGHTNESS * WARMTH


def shrink(values, target):
    factor = len(values) // target
    return values.reshape(target, factor, target, factor, 3).mean(axis=(1, 3))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('textures', type=Path)
    arguments = parser.parse_args()
    for level, (size, normal_quality, color_quality) in LEVELS.items():
        atlas = np.load(arguments.textures / f'atlas-{level}.npz')
        normal = atlas['normal'].astype(np.float32) / 32767
        color = grade(atlas['color'].astype(np.float32) / 65535)
        relief = shrink(normal, size)
        relief /= np.linalg.norm(relief, axis=2, keepdims=True)
        for label, values, quality in (('normal', relief * 0.5 + 0.5, normal_quality),
                                       ('color', shrink(color, size), color_quality)):
            path = arguments.textures / f'{label}-{level}.webp'
            Image.fromarray((np.clip(values, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=quality, method=6)
            print(path.name, path.stat().st_size // 1000, 'KB')


if __name__ == '__main__':
    main()
