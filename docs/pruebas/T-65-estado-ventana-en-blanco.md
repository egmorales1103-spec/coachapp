# T-65 — La ventana en blanco: era la prueba, no la app

**Estado al 19 dic 2026:** T-65 se retoma. La ventana en blanco que frenó la verificación el 17 dic no es un error de 0.1.1. El método de prueba capturaba una ventana tapada, que Chromium no dibuja. Pasa igual en 0.1.0. T-65 sigue sin integrar: faltan la verificación independiente, con la medición corregida, y la prueba manual de Gabriel.

## Dónde está el trabajo

| Qué | Dónde |
|---|---|
| Código | Rama `feat/cerrar-modo-de-depuracion` (3 commits: `a908dea`, `4e05f2c`, `8c9eff0`), sin PR. Carpeta local `C:\dev\coachapp-t65` |
| Instalador 0.1.1 | `C:\dev\coachapp-instaladores\0.1.1\` (fuera del repo), SHA-256 `39cac5427aa3f8f5026cd0d063549fe433469ed800a04ba8690586ac3f4ce342`, commit `4e05f2c` |
| Evidencia del implementador | `docs/pruebas/T-65-cerrar-modo-de-depuracion.md` en esa rama |
| Ficha | `docs/tareas/T-65-cerrar-modo-de-depuracion.md` (aprobada el 17 dic 2026) |

## Qué se hizo en T-65

- Cinco fusibles de Electron: sin modo Node, sin `NODE_OPTIONS`, sin `--inspect`, integridad de `app.asar` y carga solo desde él.
- La app empaquetada se cierra si la abren con `--remote-debugging-port` o `--remote-debugging-pipe`.
- La app instalada no tiene herramientas de desarrollo.

En esa rama pasan 2894 pruebas. El implementador probó con el paquete real que:
- los puertos de depuración no se abren;
- un `app.asar` modificado no carga;
- la app abre datos creados con 0.1.0, desbloquea, respalda y restaura.

## Lo que se vio el 17 dic

Al abrir 0.1.1, la ventana capturada a veces salía en blanco.

| Medición | 0.1.0 | 0.1.1 |
|---|---|---|
| 173 arranques alternados (pasada interrumpida) | 0 de 87 | 2 de 87 (uno de ellos quedó a medio medir) |
| Tanda de 20 arranques seguidos (implementador) | 0 | 1 |
| Tanda de 30 alternados (implementador) | 0 | 0 |
| Casos sueltos (implementador) | 0 | 2 |

En el caso que se midió completo:
- la página estaba cargada: la Automatización de UI leía «Protegé tus datos» y «Empezar»;
- `errores.log` estaba vacío;
- minimizar y restaurar la pintaba.

En los 173 arranques, todos los que quedaron en primer plano se pintaron: 79 de 0.1.0 y 76 de 0.1.1. El único blanco medido completo fue con la ventana detrás de otra (1 de 10 en 0.1.1, 0 de 8 en 0.1.0).

## El experimento del 19 dic

**Hipótesis:** Chromium no dibuja una ventana que cree tapada, para ahorrar trabajo. La prueba capturaba la ventana con `PrintWindow` sin traerla al frente. Si la app quedaba detrás de otra ventana, la captura salía en blanco aunque la app estuviera bien.

**Cómo se probó:**
- 40 arranques alternados: 20 de 0.1.0 y 20 de 0.1.1, sin tocar la computadora.
- Antes de cada arranque, una ventana gris, siempre encima, tapaba toda la pantalla.
- Se midió tres veces:
  1. a los 6 segundos, con la app tapada (`PrintWindow`);
  2. 2 segundos después de quitar la ventana gris (`PrintWindow`);
  3. lo que muestra la pantalla real con la app al frente (copia de la pantalla, sin `PrintWindow`).

| Medición | 0.1.0 | 0.1.1 |
|---|---|---|
| En blanco tapada | 20 de 20 | 20 de 20 |
| En blanco al quitar la ventana gris | 0 de 20 | 0 de 20 |
| En blanco en la pantalla real | 0 de 20 | 0 de 19 |

En un arranque de 0.1.1, Windows no dejó traer la app al frente y no se pudo copiar la pantalla. Al quitar la ventana gris, ese arranque también estaba pintado.

**Conclusión:**
- Una ventana tapada sale en blanco siempre, en las dos versiones. No lo causa T-65.
- Apenas la ventana se ve, se pinta.
- Los blancos del 17 dic eran arranques que quedaron detrás de otra ventana. Pasaba más con 0.1.1 porque comprobar la integridad de `app.asar` atrasa un poco el arranque, y por eso 0.1.1 quedaba detrás más veces.
- Minimizar y restaurar la pintaba porque la traía al frente.
- Un coach no lo vería, porque siempre mira la ventana.

## Cómo medir de ahora en adelante

- No contar como blanco una captura de `PrintWindow` con la ventana detrás de otra.
- Para saber si la app se pinta, traerla al frente y copiar lo que muestra la pantalla.
- Antes de culpar a una versión, repetir con una ventana que tape la app a propósito, en las dos versiones.

## Lo que falta para cerrar T-65

1. **Verificación independiente con la medición corregida.** Incluye los parámetros de Chromium fuera de la ficha: `--renderer-cmd-prefix`, `--gpu-launcher`, `--no-sandbox`, `--js-flags` y `--load-extension`.
2. **Prueba manual de Gabriel:**
   - actualizar encima de 0.1.0 instalada;
   - pasar por el asistente de instalación;
   - probar `Ctrl+Shift+I` a mano;
   - correr `npm run dev`.
3. **Límites de siempre:** computadora limpia, sin internet y el aviso de Windows ante un ejecutable sin firma.
4. **Integración:** PR de T-65. Después, T-50 parte del instalador 0.1.1.

## Aparte, fuera de T-65

Hoy la ventana se muestra antes de tener contenido y sin color de fondo, así que en cada arranque hay un destello blanco breve. Se arregla así:
- crear la ventana oculta y con el fondo oscuro de la interfaz;
- mostrarla con `ready-to-show`;
- si ese evento no llega en unos segundos, mostrarla igual.

Es un cambio estético, no corrige ningún error. Se propone como tarea chica aparte.
