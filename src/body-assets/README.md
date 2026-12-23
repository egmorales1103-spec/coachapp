# Recursos 3D del cuerpo

Contrato entre `tools/3d` (los genera) y el visor (los consume). No edités estos archivos a mano: se regeneran con los pasos de `tools/3d/README.md`.

## Archivos

| Archivo                                            | Contenido                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------- |
| `body-high.glb`, `body-medium.glb`, `body-low.glb` | El mismo cuerpo con tres niveles de detalle, igual esqueleto y nombres de nodo  |
| `equipment.glb`                                    | Un nodo raíz por equipo: `barbell`, `dumbbell`, `bench`, `pullup-bar`, `mat`    |
| `exercises/<id>.glb`                               | Esqueleto y un solo clip llamado `<id>`, con las pistas del equipo que se mueve |
| `manifest.json`                                    | Índice de todo lo anterior                                                      |

## Reglas

- Metros, Y hacia arriba, la figura mira a +Z y las plantas están en y = 0. La derecha del cuerpo es X negativa.
- Cada músculo elegible es un nodo `<id>.L` y otro `<id>.R`, con `extras.muscle`, `extras.side` y `extras.selectable: true`. Los ids son los de `src/shared/platform/muscles.ts`. Lo que empieza con `passive.` no se elige.
- Los archivos usan `EXT_meshopt_compression`, así que el cargador necesita `MeshoptDecoder`.
- Tres materiales: `muscle`, `connective` y `skin`. `COLOR_0` es oclusión en gris. La textura base viene apagada a propósito: el color del músculo elegido lo pone el visor.
- `GLTFLoader` quita los puntos de los nombres: usá `userData.name`, `userData.muscle` y `userData.side`.
- No llamés a `skeleton.pose()`: la compresión guarda parte de la escala en las matrices de enlace y el cuerpo se hunde.

## Manifiesto

- `restPose`: rotación por articulación de la pose natural de pie (brazos a los lados). La que no aparece queda en identidad. Es la pose del explorador; la pose del archivo es la anatómica, con las palmas al frente.
- `muscles[]`: `center`, `radius` y `cameraDirection` del lado izquierdo en la pose natural. Para el derecho, invertí el signo de X.
- `exercises.<id>`: `duration`, `keyPoses` (segundos), `phases`, `cameras` (grados y metros) y `equipment`. Un equipo con `position` está fijo; sin ella, lo mueve el clip con el nombre `as`.
- `contacts`, `balanced` y `load` los usa la revisión numérica.

## Agregar un ejercicio

1. Creá `tools/3d/exercises/<id>.json` con el id del catálogo (`src/shared/platform/exercises.ts`).
2. Si el movimiento es nuevo, agregá su solucionador en `tools/3d/solvers.py`.
3. Generá, publicá y revisá como dice `tools/3d/README.md`. `tests/body-assets.test.ts` falla si un pie o una mano desliza más de 2 mm, si algo se atraviesa más de 5 mm, si el ciclo no cierra o si el centro de masa se sale del apoyo.

Origen y licencia de la anatomía: `docs/licencias-3d.md`. La atribución a BodyParts3D es obligatoria.
