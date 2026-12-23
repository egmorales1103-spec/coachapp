# Rendimiento del visor 3D

Medido el 23 dic 2026 con el **modelo provisional**. Hay que repetirlo cuando lleguen los modelos definitivos.

## Cómo se midió

- Comando: `npm run medir:visor`. Construye el laboratorio, lo sirve con la misma política de seguridad de la app del cliente y lo abre en Chrome sin ventana, con la GPU real (AMD Radeon integrada del Ryzen 7 7730U, Direct3D 11).
- Cuerpo: 4 segundos de giro continuo. Ejercicio: 4 segundos de sentadilla en bucle, con sombras en movimiento.
- «Con sincronía» es lo que ve la persona. «Sin límite» quita la sincronía vertical y muestra cuánto cuesta de verdad cada cuadro.
- El celular es **emulado**: pantalla de 390x844 y procesador frenado 4 veces, pero con la GPU de la computadora. No reemplaza la prueba en un teléfono real.
- Otros programas estaban abiertos en la máquina. Entre corridas, el celular emulado sin límite varió entre 8 y 32 ms; el escritorio, entre 2,7 y 4,9 ms.

## Resultados

| Pantalla | Vista | Con sincronía: promedio / p95 | Sin límite: promedio / p95 | Primer cuadro | Descarga |
|---|---|---|---|---|---|
| 1366x768 | Cuerpo | 17,6 / 18,2 ms | 3,2 / 5,1 ms | 3,2 s | 7,59 MB |
| 1366x768 | Ejercicio | 17,6 / 18,2 ms | 3,3 / 5,0 ms | 2,4 s | 7,67 MB |
| 1920x1080 a 1,25 | Cuerpo | 17,5 / 18,4 ms | 2,7 / 4,2 ms | 1,8 s | 7,59 MB |
| 1920x1080 a 1,25 | Ejercicio | 17,7 / 18,4 ms | 3,2 / 4,8 ms | 2,0 s | 7,67 MB |
| 390x844 emulado | Cuerpo | 20,2 / 35,6 ms | 8,4 / 14,5 ms | 3,0 s | 4,55 MB |
| 390x844 emulado | Ejercicio | 19,5 / 35,7 ms | 16,1 / 34,0 ms | 3,0 s | 4,63 MB |

El primer cuadro se mide sin caché y desde el mismo equipo: no incluye el tiempo de internet.

| | Cuerpo | Ejercicio |
|---|---|---|
| Llamadas de dibujo, sombras incluidas | 128 | 36 |
| Triángulos en nivel alto, sombras incluidas | 535.916 | 806.630 |
| Triángulos en nivel medio, sombras incluidas | 244.052 | 368.834 |
| Memoria de JavaScript | 10 a 14 MB | 9 a 14 MB |

La memoria de la GPU no se midió: el navegador no la informa.

## Qué dicen los números

- En el escritorio el promedio es de 57 cuadros por segundo. Lo limita la sincronía de la pantalla, no el visor: cada cuadro cuesta cerca de 3 ms.
- El celular emulado promedia unos 50 cuadros por segundo, con tirones de hasta 71 ms.
- El cuerpo quieto dibuja 0 cuadros.

## Qué se cambió por las mediciones

- **Ejercicio:** las piezas se unen por papel (principal, ayuda, resto). Bajó de 210 a 36 llamadas de dibujo.
- **Resolución adaptable:** bajaba por los tirones de la carga y no se recuperaba en pantallas que entregan 17,5 ms. Ahora usa la mediana y, si subir sale mal, espera más antes de volver a probar.
- **`three-mesh-bvh` no se agregó:** el toque se resuelve sobre piezas quietas con cajas simples, sin necesidad de otra dependencia.
