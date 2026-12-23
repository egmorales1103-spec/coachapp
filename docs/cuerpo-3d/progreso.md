# Progreso del cuerpo 3D

## Listo

- Cuerpo anatómico con 29 músculos elegibles por lado, en tres niveles. Cada nivel tiene su propia malla, su atlas y su textura.
- Esqueleto de 68 articulaciones, con huesos auxiliares de media rotación en hombro, axila, codo, cadera y rodilla.
- Hombro con los brazos arriba: la clavícula y la escápula acompañan al brazo, y el hueso auxiliar `axilla` recoge el dorsal y el redondo mayor contra las costillas según el ángulo. Todo va horneado en el clip.
- Tapa neutra en el fondo de la pelvis: ningún ángulo la muestra abierta.
- Pose natural de pie para el explorador (`restPose` en el manifiesto).
- Equipo: barra olímpica con discos, mancuerna, banco, barra de dominadas y colchoneta.
- Catorce ejercicios publicados. Hay una captura de cada uno en esta carpeta (cuatro ángulos: inicio, mitad y punto clave).
- Revisión numérica de cada clip en `tests/body-assets.test.ts`, que incluye velocidad y aceleración a 30 cuadros por segundo, también en el cierre del ciclo.
- Otras capturas: `sentadilla-detalle.jpg`, `pose-natural.jpg` y `niveles.jpg`.

## Medidas por ejercicio

Límites: deslizamiento 2 mm, piso y equipo 5 mm, centro de masa 45 mm, clip 150 KB, aceleración 7 m/s² y tirón (cambio de aceleración entre dos cuadros) 2,5 m/s². El primer y el último cuadro coinciden en todos. Las distancias están en milímetros.

| Ejercicio | Repetición | Peso | Deslizamiento | Piso | Equipo | Centro de masa | Aceleración | Tirón |
|---|---|---|---|---|---|---|---|---|
| `abdominal-crunch` | 3,60 s | 31 KB | 0,02 | 0,00 | 1,98 | no aplica | 1,29 | 0,64 |
| `curl-mancuernas` | 3,70 s | 37 KB | 0,03 | 0,08 | 2,34 | 1,03 | 5,42 | 1,80 |
| `dominada` | 4,25 s | 42 KB | 0,24 | 0,00 | 2,82 | no aplica | 2,85 | 1,96 |
| `elevacion-lateral` | 3,85 s | 39 KB | 0,04 | 0,08 | 2,16 | 0,77 | 4,23 | 1,68 |
| `elevacion-talones` | 3,30 s | 32 KB | 0,05 | 0,08 | 2,10 | 10,99 | 1,18 | 0,58 |
| `flexion` | 3,65 s | 35 KB | 0,13 | 0,80 | 0,00 | no aplica | 2,28 | 1,06 |
| `hip-thrust` | 3,75 s | 39 KB | 0,16 | 0,09 | 4,18 | no aplica | 2,24 | 1,03 |
| `peso-muerto-rumano` | 4,55 s | 40 KB | 0,19 | 0,09 | 2,20 | 0,64 | 3,42 | 1,56 |
| `press-banca` | 4,20 s | 35 KB | 0,20 | 0,08 | 3,36 | no aplica | 2,49 | 1,31 |
| `press-frances` | 4,05 s | 32 KB | 0,32 | 0,08 | 3,44 | no aplica | 2,98 | 1,34 |
| `press-hombros-mancuernas` | 3,85 s | 42 KB | 0,03 | 0,08 | 2,10 | 0,29 | 3,41 | 1,27 |
| `remo-barra` | 3,40 s | 38 KB | 0,22 | 0,08 | 2,11 | 0,77 | 3,81 | 2,30 |
| `sentadilla-barra` | 4,60 s | 43 KB | 0,21 | 0,25 | 2,10 | 36,96 | 2,92 | 1,69 |
| `zancada` | 4,05 s | 37 KB | 0,11 | 0,14 | 2,09 | 15,49 | 1,79 | 0,68 |

La penetración se mide en 24 instantes con el nivel medio; el deslizamiento, en todos los cuadros y en el punto medio entre cuadros. El centro de masa solo se mide en los ejercicios de pie, contra la línea que une los dos apoyos. Al hornear, `animate.py` mide si el antebrazo o la mano entran en el tronco, el muslo o la cabeza: dio 0 mm en los catorce. No se mide el brazo contra el dorsal ni si un músculo atraviesa a otro: eso se revisa mirando.

## Decisiones de ejecución

- El abdominal va con los brazos extendidos hacia las rodillas, no con las manos en la nuca. Es una variante válida y el texto del ejercicio la describe.
- La barra gira con las manos en vez de resbalar en ellas.
- La zancada es en el lugar: los dos pies quedan plantados y no hay paso adelante.

## Problemas conocidos

- Con los brazos del todo arriba (press de hombros), muy de cerca se ve deshilachada la inserción del pectoral y del dorsal en el húmero. En el nivel medio asoma una mancha pequeña de la capa de abajo en el dorsal.
- En el fondo de la sentadilla, vista de frente, queda un hueco entre el cóndilo del fémur y el tendón interno de la rodilla: la figura no tiene grasa ni cápsula articular que lo llene.
- En el nivel bajo se notan facetas en brazo, cuello y abdomen de cerca; a cuerpo entero no. Pesa 1,31 MB y tiene 46 mil triángulos, arriba de la meta de 1 MB y 30 mil: con menos, los músculos delgados se rompían.
- El pulgar cierra por debajo de la barra, pero no llega a montar sobre los dedos.
- Las facetas del nivel bajo no se arreglan con normales: ya vienen horneadas desde la malla densa. Son de silueta y piden más triángulos.
