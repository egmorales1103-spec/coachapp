# Progreso del cuerpo 3D

## Listo

- Cuerpo anatómico con 29 músculos elegibles por lado, en tres niveles. Cada nivel tiene su propia malla, su atlas y su textura.
- Esqueleto de 66 articulaciones, con huesos auxiliares de media rotación en hombro, codo, cadera y rodilla.
- Pose natural de pie para el explorador (`restPose` en el manifiesto).
- Equipo: barra olímpica con discos, mancuerna, banco, barra de dominadas y colchoneta.
- `sentadilla-barra`: 4,6 s por repetición, pies y manos fijos.
- Revisión numérica de cada clip en `tests/body-assets.test.ts`.
- Capturas: `sentadilla-barra.jpg`, `sentadilla-detalle.jpg`, `pose-natural.jpg` y `niveles.jpg`.

## Medidas de la sentadilla

| Medida | Valor | Límite |
|---|---|---|
| Deslizamiento de pies y manos | 0,67 mm | 2 mm |
| Penetración en el piso | 0,34 mm | 5 mm |
| Penetración en la barra | 2,2 mm | 5 mm |
| Diferencia entre el primer y el último cuadro | 0 mm | 0,5 mm |
| Distancia del centro de masa al medio del pie | 37 mm | 45 mm |

La penetración se mide en 24 instantes con el nivel medio; el deslizamiento, en todos los cuadros y en el punto medio entre cuadros. No se mide si un músculo atraviesa a otro: eso se revisa mirando.

## Falta

- Los demás ejercicios, en este orden: peso muerto rumano, press de banca, press de hombros, remo, dominada, curl, press francés, elevación lateral, hip thrust, abdominal, elevación de talones; zancada y flexión si alcanzan la calidad.

## Problemas conocidos

- Con los brazos arriba (la sentadilla no llega ahí), el borde del dorsal forma una esquina en la axila, la punta de la escápula asoma y en el dorsal se ven manchas oscuras de la capa de abajo. Hay que resolverlo antes del press de hombros, la dominada y la elevación lateral.
- En el fondo de la sentadilla, vista de frente, queda un hueco entre el cóndilo del fémur y el tendón interno de la rodilla: la figura no tiene grasa ni cápsula articular que lo llene.
- En el nivel bajo se notan facetas en brazo, cuello y abdomen de cerca; a cuerpo entero no. Pesa 1,25 MB y tiene 46 mil triángulos, arriba de la meta de 1 MB y 30 mil: con menos, los músculos delgados se rompían.
- El pulgar cierra por debajo de la barra, pero no llega a montar sobre los dedos.
