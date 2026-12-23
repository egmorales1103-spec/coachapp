import numpy as np

import anatomy

CENTRAL = ['pelvis', 'spine-lower', 'spine-middle', 'spine-upper', 'chest', 'neck', 'neck-upper', 'head']
FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky']
SIDE = [
    'clavicle', 'scapula', 'shoulder-mid', 'axilla', 'upperarm', 'elbow-mid', 'forearm', 'radius', 'hand',
    *[f'{finger}-{segment}' for finger in FINGERS for segment in (1, 2, 3)],
    'hip-mid', 'thigh', 'knee-mid', 'shin', 'foot', 'toes',
]
PARENT = {
    'pelvis': None, 'spine-lower': 'pelvis', 'spine-middle': 'spine-lower', 'spine-upper': 'spine-middle',
    'chest': 'spine-upper', 'neck': 'chest', 'neck-upper': 'neck', 'head': 'neck-upper',
    'clavicle': 'chest', 'scapula': 'clavicle', 'shoulder-mid': 'scapula', 'axilla': 'scapula', 'upperarm': 'scapula',
    'elbow-mid': 'upperarm', 'forearm': 'upperarm', 'radius': 'forearm', 'hand': 'radius',
    'hip-mid': 'pelvis', 'thigh': 'pelvis', 'knee-mid': 'thigh', 'shin': 'thigh', 'foot': 'shin', 'toes': 'foot',
}
for finger in FINGERS:
    PARENT[f'{finger}-1'] = 'hand'
    PARENT[f'{finger}-2'] = f'{finger}-1'
    PARENT[f'{finger}-3'] = f'{finger}-2'

HELPERS = {'shoulder-mid': 'upperarm', 'axilla': 'upperarm', 'elbow-mid': 'forearm', 'hip-mid': 'thigh', 'knee-mid': 'shin'}

LUMBAR = ['first', 'second', 'third', 'fourth', 'fifth']
ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth',
            'eleventh', 'twelfth']
DIGIT_NAMES = {'thumb': 'thumb', 'index finger': 'index', 'middle finger': 'middle', 'ring finger': 'ring',
               'little finger': 'pinky'}


def joint_order():
    order = list(CENTRAL)
    for side in ('L', 'R'):
        order += [f'{name}.{side}' for name in SIDE]
    return order


def parent_of(joint):
    base, _, side = joint.partition('.')
    parent = PARENT[base]
    if parent is None or parent in CENTRAL:
        return parent
    return f'{parent}.{side}'


def bone_joint(name):
    if 'phalanx' in name:
        if 'toe' in name:
            return 'toes'
        for digit, short in DIGIT_NAMES.items():
            if name.endswith(digit):
                if short == 'thumb':
                    return 'thumb-2' if name.startswith('proximal') else 'thumb-3'
                return f"{short}-{['proximal', 'middle', 'distal'].index(name.split()[0]) + 1}"
    if name == 'right first metacarpal bone':
        return 'thumb-1'
    if 'intervertebral disk' in name:
        name = name.replace('intervertebral disk of ', '')
    if 'lumbar vertebra' in name:
        return 'spine-middle' if LUMBAR.index(name.split()[0]) < 2 else 'spine-lower'
    if 'thoracic vertebra' in name:
        level = ORDINALS.index(name.split()[0]) + 1
        return 'chest' if level <= 7 else 'spine-upper' if level <= 11 else 'spine-middle'
    if name.endswith(' rib'):
        return 'chest' if ORDINALS.index(name.split()[1]) + 1 <= 7 else 'spine-upper'
    if 'costal cartilage' in name:
        return 'spine-upper' if name == 'right costal cartilage' else 'chest'
    if 'cervical vertebra' in name:
        return 'neck-upper' if name.startswith('third') else 'neck'
    direct = {
        'axis': 'neck-upper', 'atlas': 'head', 'hyoid bone': 'neck-upper', 'thyroid cartilage': 'neck',
        'manubrium': 'chest', 'body of sternum': 'chest', 'xiphoid process': 'chest', 'sacrum': 'pelvis',
        'pelvic cover': 'pelvis',
        'right hip bone': 'pelvis', 'right clavicle': 'clavicle', 'right scapula': 'scapula',
        'right humerus': 'upperarm', 'right ulna': 'forearm', 'right radius': 'radius', 'right femur': 'thigh',
        'right patella': 'knee-mid', 'right tibia': 'shin', 'right fibula': 'shin',
    }
    if name in direct:
        return direct[name]
    if any(word in name for word in ('scaphoid', 'lunate', 'triquetral', 'pisiform', 'trapezi', 'trapezoid',
                                     'capitate', 'hamate', 'metacarpal')):
        return 'hand'
    if any(word in name for word in ('talus', 'calcaneus', 'cuneiform', 'navicular', 'cuboid', 'metatarsal',
                                     'sesamoid')):
        return 'foot'
    if anatomy.is_bone(name):
        return 'head'
    raise KeyError(name)


def fit_sphere(points):
    system = np.c_[2 * points, np.ones(len(points))]
    solution = np.linalg.lstsq(system, (points**2).sum(axis=1), rcond=None)[0]
    return solution[:3], float(np.sqrt(solution[3] + solution[:3] @ solution[:3]))


def long_axis_ends(points):
    center = points.mean(axis=0)
    axis = np.linalg.svd(points - center, full_matrices=False)[2][0]
    axis *= -np.sign(axis[1])
    along = (points - center) @ axis
    return center + axis * along.min(), center + axis * along.max()


def femoral_head(femur):
    guess = np.array([-0.056, 0.821, 0.085])
    for radius in (0.030, 0.027, 0.026, 0.026):
        distance = np.linalg.norm(femur - guess, axis=1)
        chosen = femur[(distance < radius) & (femur[:, 0] > guess[0] - 0.012)]
        guess, size = fit_sphere(chosen)
    return guess, size


def humeral_head(humerus):
    guess = np.array([-0.163, 1.326, 0.072])
    for radius in (0.028, 0.026, 0.026):
        distance = np.linalg.norm(humerus - guess, axis=1)
        chosen = humerus[(distance < radius) & (humerus[:, 0] > guess[0] - 0.004)]
        guess, size = fit_sphere(chosen)
    return guess, size


def rest_joints(load):
    joints = {}
    disk = lambda label: load(f'intervertebral disk of {label}').mean(axis=0) * [0, 1, 1]
    joints['spine-lower'] = disk('fifth lumbar vertebra')
    joints['spine-middle'] = disk('second lumbar vertebra')
    joints['spine-upper'] = disk('eleventh thoracic vertebra')
    joints['chest'] = disk('seventh thoracic vertebra')
    joints['neck'] = disk('seventh cervical vertebra')
    joints['neck-upper'] = disk('third cervical vertebra')
    joints['head'] = np.array([0.0, 1.488, 0.078])
    hip, _ = femoral_head(load('right femur'))
    joints['thigh'] = hip
    joints['pelvis'] = np.array([0.0, hip[1], hip[2]])
    clavicle = load('right clavicle')
    joints['clavicle'] = clavicle[clavicle[:, 0] > clavicle[:, 0].max() - 0.012].mean(axis=0)
    joints['scapula'] = clavicle[clavicle[:, 0] < clavicle[:, 0].min() + 0.012].mean(axis=0)
    humerus = load('right humerus')
    joints['upperarm'], _ = humeral_head(humerus)
    distal = humerus[humerus[:, 1] < humerus[:, 1].min() + 0.018]
    joints['forearm'] = np.array([
        (distal[:, 0].min() + distal[:, 0].max()) / 2 - 0.003, distal[:, 1].mean() + 0.003, distal[:, 2].mean() + 0.001,
    ])
    radius = load('right radius')
    joints['radius'] = radius[radius[:, 1] > radius[:, 1].max() - 0.010].mean(axis=0)
    joints['hand'] = np.concatenate([load('right lunate'), load('right scaphoid')]).mean(axis=0)
    thumb_base, _ = long_axis_ends(load('right first metacarpal bone'))
    joints['thumb-1'] = thumb_base
    joints['thumb-2'], joints['thumb-3'] = long_axis_ends(load('proximal phalanx of right thumb'))
    for digit, short in DIGIT_NAMES.items():
        if short == 'thumb':
            joints['thumb-tip'] = long_axis_ends(load('distal phalanx of right thumb'))[1]
            continue
        joints[f'{short}-1'], joints[f'{short}-2'] = long_axis_ends(load(f'proximal phalanx of right {digit}'))
        joints[f'{short}-3'], joints[f'{short}-tip'] = long_axis_ends(load(f'distal phalanx of right {digit}'))
    femur = load('right femur')
    condyles = femur[femur[:, 1] < femur[:, 1].min() + 0.035]
    back = condyles[condyles[:, 2] < np.median(condyles[:, 2])]
    joints['shin'] = np.array([
        (condyles[:, 0].min() + condyles[:, 0].max()) / 2, femur[:, 1].min() + 0.021, back[:, 2].mean() + 0.008,
    ])
    talus = load('right talus')
    dome = talus[talus[:, 1] > talus[:, 1].max() - 0.012]
    joints['foot'] = dome.mean(axis=0) - [0, 0.006, 0]
    heads = [load(f'right {label} metatarsal bone') for label in ('first', 'second', 'third')]
    joints['toes'] = np.mean([bone[bone[:, 2] > bone[:, 2].max() - 0.008].mean(axis=0) for bone in heads], axis=0)
    for helper, owner in HELPERS.items():
        joints[helper] = joints[owner]
    return joints
