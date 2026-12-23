# Progreso del cuerpo 3D

## Listo

- Cuerpo anatómico con 29 músculos elegibles por lado, en tres niveles. Cada nivel tiene su propia malla, su atlas y su textura.
- Esqueleto de 66 articulaciones, con huesos auxiliares de media rotación en hombro, codo, cadera y rodilla.
- Pose natural de pie para el explorador (`restPose` en el manifiesto).
- Equipo: barra olímpica con discos, mancuerna, banco, barra de dominadas y colchoneta.
- Once ejercicios publicados: la sentadilla y los diez que no llevan los brazos arriba. Hay una captura de cada uno en esta carpeta (cuatro ángulos: inicio, mitad y punto clave).
- Revisión numérica de cada clip en `tests/body-assets.test.ts`.
- Otras capturas: `sentadilla-detalle.jpg`, `pose-natural.jpg` y `niveles.jpg`.

## Medidas por ejercicio

Límites: deslizamiento 2 mm, piso y equipo 5 mm, centro de masa 45 mm, clip 150 KB. El primer y el último cuadro coinciden en todos. Las distancias están en milímetros.

| Ejercicio | Repetición | Peso | Deslizamiento | Piso | Equipo | Centro de masa |
|---|---|---|---|---|---|---|
| `abdominal-crunch` | 3,60 s | 25 KB | 0,06 | 0,00 | 1,88 | no aplica |
| `curl-mancuernas` | 3,70 s | 30 KB | 0,38 | 0,28 | 2,52 | 1,16 |
| `elevacion-talones` | 3,30 s | 26 KB | 0,46 | 0,31 | 2,40 | 10,99 |
| `flexion` | 3,65 s | 28 KB | 0,33 | 0,91 | 0,00 | no aplica |
| `hip-thrust` | 3,75 s | 30 KB | 0,82 | 0,31 | 4,10 | no aplica |
| `peso-muerto-rumano` | 4,55 s | 30 KB | 0,91 | 0,21 | 2,52 | 0,76 |
| `press-banca` | 4,20 s | 27 KB | 1,15 | 0,00 | 3,17 | no aplica |
| `press-frances` | 4,05 s | 27 KB | 0,77 | 0,03 | 3,40 | no aplica |
| `remo-barra` | 3,40 s | 29 KB | 1,53 | 0,29 | 2,52 | 0,92 |
| `sentadilla-barra` | 4,60 s | 33 KB | 0,68 | 0,32 | 2,34 | 37,02 |
| `zancada` | 4,05 s | 29 KB | 0,40 | 0,29 | 2,34 | 15,50 |

La penetración se mide en 24 instantes con el nivel medio; el deslizamiento, en todos los cuadros y en el punto medio entre cuadros. El centro de masa solo se mide en los ejercicios de pie, contra la línea que une los dos apoyos. Al hornear, `animate.py` mide si el antebrazo o la mano entran en el tronco, el muslo o la cabeza: dio 0 mm en los once. No se mide el brazo contra el dorsal ni si un músculo atraviesa a otro: eso se revisa mirando.

## Decisiones de ejecución

- El abdominal va con los brazos extendidos hacia las rodillas, no con las manos en la nuca. Es una variante válida y evita llevar el hombro arriba, que todavía se deforma mal.
- La barra gira con las manos en vez de resbalar en ellas.
- La zancada es en el lugar: los dos pies quedan plantados y no hay paso adelante.

## Falta

- `elevacion-lateral`, `press-hombros-mancuernas` y `dominada`: dependen del hombro con los brazos arriba. No están en el manifiesto.

## Problemas conocidos

- Con los brazos arriba (la sentadilla no llega ahí), el borde del dorsal forma una esquina en la axila, la punta de la escápula asoma y en el dorsal se ven manchas oscuras de la capa de abajo. Hay que resolverlo antes del press de hombros, la dominada y la elevación lateral.
- En el fondo de la sentadilla, vista de frente, queda un hueco entre el cóndilo del fémur y el tendón interno de la rodilla: la figura no tiene grasa ni cápsula articular que lo llene.
- En el nivel bajo se notan facetas en brazo, cuello y abdomen de cerca; a cuerpo entero no. Pesa 1,25 MB y tiene 46 mil triángulos, arriba de la meta de 1 MB y 30 mil: con menos, los músculos delgados se rompían.
- El pulgar cierra por debajo de la barra, pero no llega a montar sobre los dedos.
- Desde atrás o desde los pies (flexión, press de banca) se ve abierto el fondo de la pelvis, con el hueso a la vista: la fuente no trae esa capa muscular.
- Las facetas del nivel bajo no se arreglan con normales: ya vienen horneadas desde la malla densa. Son de silueta y piden más triángulos.
