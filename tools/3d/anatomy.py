import re

SELECTABLE = {
    'trapezius-upper': ['descending part of right trapezius'],
    'trapezius-middle': ['transverse part of right trapezius'],
    'trapezius-lower': ['ascending part of right trapezius'],
    'deltoid-anterior': ['clavicular part of right deltoid'],
    'deltoid-lateral': ['acromial part of right deltoid'],
    'deltoid-posterior': ['spinal part of right deltoid'],
    'pectoralis-major': [
        'clavicular part of right pectoralis major',
        'sternocostal part of right pectoralis major',
        'abdominal part of right pectoralis major',
    ],
    'serratus-anterior': ['right serratus anterior'],
    'biceps-brachii': ['long head of right biceps brachii', 'short head of right biceps brachii'],
    'brachialis': ['right brachialis'],
    'brachioradialis': ['right brachioradialis'],
    'triceps-brachii': [
        'long head of right triceps brachii',
        'lateral head of right triceps brachii',
        'medial head of right triceps brachii',
    ],
    'forearm-flexors': [
        'right flexor carpi radialis',
        'right palmaris longus',
        'humeral head of right flexor carpi ulnaris',
        'ulnar head of right flexor carpi ulnaris',
        'humeroulnar head of right flexor digitorum superficialis',
        'radial head of right flexor digitorum superficialis',
        'right flexor digitorum profundus',
        'right flexor pollicis longus',
        'humeral head of right pronator teres',
        'ulnar head of right pronator teres',
    ],
    'forearm-extensors': [
        'right extensor carpi radialis longus',
        'right extensor carpi radialis brevis',
        'right extensor digitorum',
        'right extensor digiti minimi',
        'humeral head of right extensor carpi ulnaris',
        'ulnar head of right extensor carpi ulnaris',
        'right abductor pollicis longus',
        'right extensor pollicis brevis',
        'right extensor pollicis longus',
        'right extensor indicis',
        'right anconeus',
        'right supinator',
    ],
    'rectus-abdominis': ['right rectus abdominis'],
    'obliques': ['right external oblique'],
    'latissimus-dorsi': ['right latissimus dorsi'],
    'teres-major': ['right teres major'],
    'infraspinatus': ['right infraspinatus muscle', 'right teres minor'],
    'rhomboids': ['right rhomboid major', 'right rhomboid minor'],
    'erector-spinae': [
        'right iliocostalis lumborum',
        'right iliocostalis thoracis',
        'right longissimus thoracis',
        'right spinalis thoracis',
    ],
    'gluteus-maximus': ['right gluteus maximus'],
    'gluteus-medius': ['right gluteus medius', 'right gluteus minimus'],
    'quadriceps': [
        'right rectus femoris',
        'right vastus lateralis',
        'right vastus medialis',
        'right vastus intermedius',
    ],
    'adductors': [
        'right adductor longus',
        'right adductor brevis',
        'right adductor magnus',
        'right adductor minimus',
        'right pectineus',
        'right gracilis',
    ],
    'hamstrings': [
        'long head of right biceps femoris',
        'short head of right biceps femoris',
        'right semitendinosus',
        'right semimembranosus',
    ],
    'gastrocnemius': [
        'medial head of right gastrocnemius',
        'lateral head of right gastrocnemius',
    ],
    'soleus': ['right soleus'],
    'tibialis-anterior': ['right tibialis anterior'],
}

PASSIVE_MUSCLES = [
    'right sternocleidomastoid', 'right splenius capitis', 'right splenius cervicis', 'right levator scapulae',
    'right scalenus anterior', 'right scalenus medius', 'right scalenus posterior', 'right omohyoid',
    'right sternohyoid', 'right sternothyroid', 'right thyrohyoid', 'right semispinalis capitis',
    'right longissimus capitis', 'right iliocostalis cervicis', 'right subclavius', 'right pectoralis minor',
    'right supraspinatus', 'right subscapularis', 'right coracobrachialis', 'right pronator quadratus',
    'right sartorius', 'right tensor fasciae latae', 'right iliacus', 'right psoas major',
    'right piriformis', 'right quadratus femoris', 'right obturator externus', 'right obturator internus',
    'right fibularis longus', 'right fibularis brevis', 'right fibularis tertius',
    'right extensor digitorum longus', 'right extensor hallucis longus', 'right flexor digitorum longus',
    'right flexor hallucis longus', 'right tibialis posterior', 'right popliteus', 'right plantaris',
    'anterior belly of right digastric', 'posterior belly of right digastric', 'right stylohyoid',
    'right mylohyoid', 'external intercostal muscle', 'right pyramidalis',
]

PASSIVE_TENDONS = ['right iliotibial tract', 'right calcaneal tendon', 'linea alba', 'right inguinal ligament']

HEAD_PART = re.compile(
    r'frontalis|occipitalis|temporoparietalis|temporalis|orbicularis|zygomaticus|levator labii|levator anguli'
    r'|depressor|mentalis|risorius|buccinator|masseter|nasalis|procerus|corrugator|epicranius|eyeball|\bear\b'
    r'|nasal cartilages|platysma'
)

BONE = re.compile(
    r'vertebra$|^atlas$|^axis$|intervertebral disk|costal cartilage|\brib$|manubrium|sternum|xiphoid|sacrum|hip bone'
    r'|clavicle|scapula$|humerus|radius$|ulna$|scaphoid|lunate|triquetral|pisiform|trapezium$|trapezoid$|capitate'
    r'|hamate|metacarpal|phalanx|femur|patella|tibia$|fibula$|talus|calcaneus|cuneiform bone|navicular|cuboid'
    r'|metatarsal|mandible|maxilla|\bbone$|vomer|ethmoid|tooth|^hyoid|nasal concha|thyroid cartilage|sesamoid'
)


def is_bone(name):
    return bool(BONE.search(name)) and not name.startswith('set of')
