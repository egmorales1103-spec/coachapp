import argparse
import csv
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from remote_zip import open_remote_zip

BASE_URL = 'https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915'
ARCHIVE = 'BodyParts3D_3.0_obj_95.zip'

EXCLUDED = re.compile(
    r'artery|vein|vena|aorta|gyrus|gyri|sulcus|lobe|lobule|ventricle|commissure|fornix|capsule|colliculus|thalam'
    r'|geniculate|habenula|pineal|pons|midbrain|medulla|cerebell|corpus|nucleus|putamen|pallid|amygdala|hippocamp'
    r'|optic|stria|septum pell|terminalis|callosum|cinereum|mammillary|peduncle|fossa|aqueduct|canal|plexus|insula'
    r'|white matter|chiasm|forebrain|heart|valve|papillary|coronary|sinus|cardiac|celiac|trunk of|lung|bronch|trachea'
    r'|liver|spleen|pancrea|stomach|duoden|jejun|ileum|colon|rectum|taenia|appendix|gallbladder|esophagus|kidney'
    r'|ureter|urinary|urethra|prostate|testis|epididymis|penis|deferent|seminal|adrenal|thymus|pituitary|foramen'
    r'|diaphragm|innermost|internal intercostal|transversus|labial|tongue|coccyg|pubic hair|anal sphincter|levator ani'
    r'|lumbar rotator|cervical rotator|thoracic rotator|multifidus|levatores|intertransversari|interspinales|mitral'
    r'|tricuspid|interosseous membrane'
)


def read_names(folder):
    names = {}
    with open(folder / 'parts_list_e.txt', encoding='utf8') as handle:
        for row in list(csv.reader(handle, delimiter='\t'))[1:]:
            names[row[0]] = row[1]
    with open(folder / 'composite_parts.txt', encoding='utf8') as handle:
        for row in list(csv.reader(handle, delimiter='\t'))[1:]:
            names.setdefault(row[0], row[1])
            names.setdefault(row[2], row[3])
    return names


def is_left(name):
    return name.startswith('left ') or ' left ' in f' {name} '


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('target', type=Path)
    parser.add_argument('--workers', type=int, default=6)
    arguments = parser.parse_args()
    target = arguments.target
    target.mkdir(parents=True, exist_ok=True)
    names = read_names(target)
    meshes = target / 'obj'
    meshes.mkdir(exist_ok=True)
    local = threading.local()

    def archive():
        if not hasattr(local, 'archive'):
            local.archive = open_remote_zip(f'{BASE_URL}/{ARCHIVE}')
        return local.archive

    entries = []
    for info in archive().infolist():
        identifier = Path(info.filename).stem
        name = names.get(identifier)
        if not info.filename.endswith('.obj') or name is None:
            continue
        if is_left(name) or EXCLUDED.search(name):
            continue
        entries.append((info, identifier, name))
    print(len(entries), sum(entry[0].compress_size for entry in entries) // 1_000_000, 'MB')
    with open(target / 'selection.tsv', 'w', encoding='utf8') as handle:
        for _, identifier, name in entries:
            handle.write(f'{identifier}\t{name}\n')

    def download(entry):
        info, identifier, name = entry
        output = meshes / f'{identifier}.obj'
        if output.exists() and output.stat().st_size == info.file_size:
            return
        output.write_bytes(archive().read(info.filename))
        print(identifier, name, flush=True)

    with ThreadPoolExecutor(arguments.workers) as pool:
        list(pool.map(download, sorted(entries, key=lambda entry: entry[0].header_offset)))


if __name__ == '__main__':
    main()
