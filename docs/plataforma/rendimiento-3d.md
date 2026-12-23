# Rendimiento del visor 3D

Medido el 23 dic 2026 con los modelos definitivos y la sentadilla animada.

## Cómo se midió

- Comando: `npm run medir:visor`. Construye el laboratorio, lo sirve con la misma política de seguridad de la app del cliente y lo abre en Chrome sin ventana, con la GPU real (AMD Radeon integrada del Ryzen 7 7730U, Direct3D 11).
- Cuerpo: 4 segundos de giro continuo. Ejercicio: 4 segundos de sentadilla en bucle, con sombras en movimiento.
- «Con sincronía» es lo que ve la persona. «Sin límite» quita la sincronía vertical y muestra cuánto cuesta de verdad cada cuadro.
- El celular es **emulado**: pantalla de 390x844 y procesador frenado 4 veces, pero con la GPU de la computadora. No reemplaza la prueba en un teléfono real.
- Otros programas estaban abiertos en la máquina. Una medición anterior, con más carga, dio hasta 32 ms por cuadro en el celular emulado: el número de una sola corrida es orientativo.

## Resultados

| Pantalla | Vista | Con sincronía: promedio / p95 | Sin límite: promedio / p95 | Primer cuadro | Descarga |
|---|---|---|---|---|---|
| 1366x768 | Cuerpo | 17,6 / 18,1 ms | 2,2 / 2,8 ms | 2,4 s | 6,98 MB |
| 1366x768 | Ejercicio | 17,7 / 18,3 ms | 2,6 / 3,3 ms | 2,0 s | 7,21 MB |
| 1920x1080 a 1,25 | Cuerpo | 17,7 / 18,2 ms | 2,3 / 3,0 ms | 1,1 s | 6,98 MB |
| 1920x1080 a 1,25 | Ejercicio | 17,6 / 18,1 ms | 2,6 / 3,4 ms | 1,1 s | 7,21 MB |
| 390x844 emulado | Cuerpo | 17,7 / 18,1 ms | 7,3 / 11,0 ms | 2,0 s | 3,37 MB |
| 390x844 emulado | Ejercicio | 17,7 / 18,1 ms | 8,4 / 11,0 ms | 2,0 s | 3,59 MB |

El primer cuadro se mide sin caché y desde el mismo equipo: no incluye el tiempo de internet.

| | Cuerpo | Ejercicio |
|---|---|---|
| Llamadas de dibujo, sombras incluidas | 128 | 39 |
| Triángulos en nivel alto, sombras incluidas | 535.224 | 841.724 |
| Triángulos en nivel medio, sombras incluidas | 183.870 | 314.693 |
| Memoria de JavaScript | 9 a 14 MB | 9 a 14 MB |

La memoria de la GPU no se midió: el navegador no la informa.

## Qué dicen los números

- En el escritorio el promedio es de 56 a 57 cuadros por segundo. Lo limita la sincronía de la pantalla, no el visor: cada cuadro cuesta entre 2 y 3 ms.
- El celular emulado también llega al ritmo de la pantalla: cada cuadro cuesta unos 8 ms, y el peor medido con sincronía fue de 21 ms.
- Sin límite, el cuerpo en escritorio tuvo un cuadro aislado de unos 300 ms por corrida; con sincronía no apareció. No se investigó la causa.
- El cuerpo quieto dibuja 0 cuadros.

## Qué se cambió por las mediciones

- **Ejercicio:** las piezas se unen por papel (principal, ayuda, resto). Bajó de 210 a 39 llamadas de dibujo.
- **Resolución adaptable:** bajaba por los tirones de la carga y no se recuperaba en pantallas que entregan 17,5 ms. Ahora usa la mediana y, si subir sale mal, espera más antes de volver a probar.
- **`three-mesh-bvh` no se agregó:** el toque se resuelve sobre piezas quietas con cajas simples, sin necesidad de otra dependencia.
