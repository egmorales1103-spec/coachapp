# Rendimiento del visor 3D

Medido el 23 dic 2026 con los modelos definitivos: el cuerpo y los 14 ejercicios.

## Cómo se midió

- Comando: `npm run medir:visor`. Construye el laboratorio, lo sirve con la misma política de seguridad de la app del cliente y lo abre en Chrome sin ventana, con la GPU real.
- Equipo: laptop con Ryzen 7 7730U, 14 GB de RAM y gráficos AMD Radeon integrados (Direct3D 11).
- Cuerpo: 4 segundos de giro continuo. Ejercicio: 4 segundos del movimiento en bucle, con sombras.
- Cada vista se abrió tres veces desde cero, sin caché. Cada número es la mediana de las tres; el p95 y el peor cuadro son la mediana de los tres p95 y de los tres peores.
- «Con sincronía» es lo que ve la persona. «Sin límite» quita la sincronía vertical y muestra cuánto cuesta de verdad cada cuadro.

## Resultados

Milisegundos por cuadro, promedio / p95. A 60 cuadros por segundo hay 16,7 ms por cuadro; a 30, 33,3 ms.

| Vista | 1366x768 con sincronía | 1366x768 sin límite | Celular emulado con sincronía | Celular emulado sin límite |
|---|---|---|---|---|
| **Cuerpo girando** | 16,7 / 16,8 | 2,6 / 3,9 | 17,0 / 16,8 | 9,8 / 12,8 |
| abdominal-crunch | 16,7 / 16,8 | 3,3 / 3,9 | 16,7 / 16,8 | 9,6 / 12,3 |
| curl-mancuernas | 16,7 / 16,8 | 3,0 / 3,7 | 16,9 / 16,8 | 9,6 / 12,8 |
| dominada | 16,7 / 16,8 | 2,8 / 4,1 | 16,7 / 16,8 | 6,6 / 9,1 |
| elevacion-lateral | 16,7 / 16,8 | 3,2 / 4,6 | 16,7 / 16,8 | 10,6 / 17,2 |
| elevacion-talones | 16,7 / 16,9 | 2,9 / 3,7 | 17,2 / 17,0 | 9,1 / 15,0 |
| flexion | 16,7 / 17,0 | 3,3 / 3,1 | 16,7 / 16,8 | 12,0 / 24,2 |
| hip-thrust | 16,7 / 17,1 | 3,2 / 4,7 | 16,7 / 16,8 | 12,3 / 17,4 |
| peso-muerto-rumano | 16,7 / 17,2 | 2,7 / 3,8 | 17,1 / 16,8 | 12,5 / 26,0 |
| press-banca | 16,7 / 17,1 | 3,0 / 4,3 | 16,7 / 16,8 | 13,7 / 30,8 |
| press-frances | 16,7 / 17,1 | 3,6 / 5,0 | 17,1 / 16,8 | 10,6 / 15,8 |
| press-hombros-mancuernas | 16,7 / 17,0 | 3,1 / 4,4 | 16,7 / 16,8 | 11,7 / 17,9 |
| remo-barra | 16,7 / 17,1 | 3,2 / 4,4 | 16,7 / 16,8 | 13,4 / 30,0 |
| sentadilla-barra | 16,7 / 17,0 | 3,2 / 4,5 | 16,7 / 16,8 | 10,1 / 14,6 |
| zancada | 16,7 / 16,8 | 3,1 / 4,3 | 16,7 / 16,8 | 12,5 / 28,2 |

En 1920x1080, con densidad 1,25:

| Vista | Con sincronía | Sin límite |
|---|---|---|
| cuerpo | 16,7 / 16,9 | 2,7 / 3,8 |
| sentadilla-barra | 16,7 / 17,0 | 3,0 / 4,2 |

| | 1366x768 | Celular emulado |
|---|---|---|
| Nivel del modelo | alto | medio |
| Primer cuadro del cuerpo | 1,8 s | 2,4 s |
| Primer cuadro de un ejercicio | 1,2 a 2,1 s | 2,5 a 3,5 s |
| Descarga del cuerpo, con programa | 7,09 MB | 3,45 MB |
| Descarga de un ejercicio, con cuerpo y programa | 7,12 a 7,32 MB | 3,49 a 3,69 MB |
| Llamadas de dibujo: cuerpo / ejercicios | 128 / 21 a 48 | 128 / 21 a 48 |
| Triángulos: cuerpo / ejercicios, en miles | 549 / 825 a 896 | 190 / 286 a 357 |
| Memoria de JavaScript | 9 a 16 MB | igual |

Las llamadas y los triángulos incluyen las sombras. El cuerpo quieto dibuja 0 cuadros.

## Qué dicen los números

- En el escritorio, el cuerpo y los 14 ejercicios van a 60 cuadros por segundo. Cada cuadro cuesta de 2,7 a 3,6 ms en los ejercicios: queda margen de sobra.
- El celular emulado promedia de 58 a 60. En algunas vistas hubo un cuadro suelto de 33 a 50 ms.
- Los tiempos sin límite del celular emulado cambian mucho con la carga de la computadora (de 16 a 31 ms de p95 en el mismo ejercicio entre corridas), así que sirven como orden de magnitud y no para comparar ejercicios.
- Sin límite, el escritorio tuvo cuadros aislados de 100 a 830 ms en ocho ejercicios. Con sincronía no aparecieron. No se investigó la causa.

## Límites de esta medición

- El celular es **emulado**: pantalla de 390x844 y procesador frenado 4 veces, pero con la GPU de la computadora. No reemplaza la prueba en un teléfono real.
- El nivel bajo (teléfonos con poca memoria o ahorro de datos) se midió aparte, simulando 2 GB, en el cuerpo y 6 de los 14 ejercicios, tres corridas cada uno: 16,7 ms con sincronía (p95 17,1), primer cuadro entre 2,0 y 3,1 s, descarga de 2,5 a 2,7 MB y entre 115 y 243 mil triángulos.
- La computadora no estaba dedicada: tenía otros programas abiertos y por momentos corrieron pruebas de otras tareas. El uso del procesador, mirado tres veces, estuvo entre 10 y 22 %.
- El primer cuadro no incluye el tiempo de internet: los archivos salen del mismo equipo.
- La memoria de la GPU no se midió: el navegador no la informa.

## Qué se cambió por las mediciones

- **Ejercicio:** las piezas se unen por papel (principal, ayuda, resto). Bajó de 210 a 39 llamadas de dibujo.
- **Resolución adaptable:** bajaba por los tirones de la carga y no se recuperaba en pantallas que entregan 17,5 ms. Ahora usa la mediana y, si subir sale mal, espera más antes de volver a probar.
- **`three-mesh-bvh` no se agregó:** el toque se resuelve sobre piezas quietas con cajas simples, sin necesidad de otra dependencia.
