# Taller 3D

Genera todo lo que hay en `src/body-assets/`. Las descargas y los intermedios viven en `.cache-3d/`, que git ignora.

## Preparar

Python 3.13 y Node 24. Nada se instala global:

```bash
python -m venv .cache-3d/venv
.cache-3d/venv/Scripts/python -m pip install -r tools/3d/requirements.txt
```

## Generar

Con `P=.cache-3d/venv/Scripts/python`, desde la raíz del repositorio:

```bash
$P tools/3d/download_sources.py .cache-3d/src
$P tools/3d/convert_sources.py .cache-3d/src/v3
$P tools/3d/build_geometry.py .cache-3d/src/v3 .cache-3d/build/high
$P tools/3d/build_lowpoly.py .cache-3d/build/high .cache-3d/build
$P tools/3d/bake_textures.py .cache-3d/build/high .cache-3d/build
$P tools/3d/encode_textures.py .cache-3d/build/textures
$P tools/3d/build_weights.py .cache-3d/src/v3 .cache-3d/build/weights.npz
$P tools/3d/export_body.py .cache-3d/src/v3 .cache-3d/build
$P tools/3d/rest_pose.py .cache-3d/build
$P tools/3d/animate.py .cache-3d/build tools/3d/exercises/*.json
$P tools/3d/build_equipment.py .cache-3d/build/equipment-source.glb
node tools/3d/optimize.mjs .cache-3d/build .cache-3d/out
node tools/3d/publish.mjs .cache-3d/build .cache-3d/out src/body-assets
npx biome check --write src/body-assets/manifest.json
node tools/3d/inspect-clips.ts src/body-assets
```

Si solo cambiás un ejercicio, alcanza con `animate.py`, `publish.mjs` e `inspect-clips.ts`. Si solo cambiás el color, con `encode_textures.py`, `export_body.py` y lo que sigue.

`build_geometry.py` y `bake_textures.py` usan entre 3 y 6 GB de memoria.

## Mirar

```bash
node tools/3d/preview/capture.mjs --serve
node tools/3d/preview/capture.mjs tomas.json
```

El primero sirve el visor de estudio; el segundo guarda capturas. Usa el Chrome instalado.

## Qué hace cada archivo

| Archivo | Qué hace |
|---|---|
| `anatomy.py` | A qué músculo o grupo pertenece cada pieza de BodyParts3D |
| `build_geometry.py` | Limpia y corta las piezas, pinta fibra y tendón, y simplifica cara, manos y pies |
| `build_lowpoly.py` | Reduce triángulos y arma el atlas de cada nivel |
| `bake_textures.py`, `encode_textures.py` | Pasan el relieve de la malla densa a la textura y ajustan el color |
| `rig.py`, `build_weights.py` | Articulaciones y pesos, calculados con un campo armónico dentro del volumen |
| `kinematics.py`, `limbs.py` | Esqueleto, cinemática inversa de brazos y piernas, y agarre |
| `tempo.py` | Curvas de bajada, pausa y subida, y respiración |
| `solvers.py` | Un solucionador por tipo de movimiento |
| `surface.py` | Piel posada: distancia al equipo, apoyo en el banco y choques del cuerpo consigo mismo |
| `animate.py` | Hornea los clips a partir de los JSON e informa el contacto propio |
| `inspect-clips.ts` | Revisión numérica de cada clip |
