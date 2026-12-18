# T-65 — Estado al 17 dic 2026: en pausa por una ventana en blanco sin explicar

**T-65 no está integrada ni verificada.** El código está hecho y probado por el implementador, pero la verificación independiente se interrumpió dos veces y queda un hallazgo abierto. No se entrega el instalador 0.1.1.

## Dónde está el trabajo

| Qué | Dónde |
|---|---|
| Código | Rama `feat/cerrar-modo-de-depuracion` (3 commits: `a908dea`, `4e05f2c`, `8c9eff0`), sin PR. Carpeta local `C:\dev\coachapp-t65` |
| Instalador 0.1.1 | `C:\dev\coachapp-instaladores\0.1.1\` (fuera del repo), SHA-256 `39cac5427aa3f8f5026cd0d063549fe433469ed800a04ba8690586ac3f4ce342`, commit `4e05f2c` |
| Evidencia del implementador | `docs/pruebas/T-65-cerrar-modo-de-depuracion.md` en esa rama |
| Ficha | `docs/tareas/T-65-cerrar-modo-de-depuracion.md` (aprobada el 17 dic 2026) |

## Qué se hizo

Cinco fusibles de Electron (sin modo Node, sin `NODE_OPTIONS`, sin `--inspect`, integridad de `app.asar` y carga solo desde él), cierre de la app empaquetada ante `--remote-debugging-port` o `--remote-debugging-pipe`, y sin herramientas de desarrollo en la app instalada. 2894 pruebas pasan en esa rama.

Según el implementador, probado con el paquete real: los puertos de depuración no se abren, `app.asar` modificado no carga, y la app abre datos creados con 0.1.0, desbloquea, respalda y restaura.

## El problema abierto: ventana en blanco

Al abrir 0.1.1, la ventana a veces queda **en blanco**.

| Medición | 0.1.0 | 0.1.1 |
|---|---|---|
| 173 arranques alternados (pasada interrumpida) | 0 de 87 | 2 de 87 (uno de ellos quedó a medio medir) |
| Tanda de 20 arranques seguidos (implementador) | 0 | 1 |
| Tanda de 30 alternados (implementador) | 0 | 0 |
| Casos sueltos (implementador) | 0 | 2 |

Lo observado en un caso: sigue en blanco a los 26 segundos, hay proceso de interfaz, `errores.log` queda vacío, y **minimizar y restaurar la pinta**. La ventana en blanco no estaba en primer plano en los dos casos medidos.

**Lo que no se sabe:**
- Si lo causa T-65 o ya pasaba antes. Con estas cifras, 2 contra 0 puede ser azar; faltan arranques.
- Cuál cambio lo provocaría (fusibles, integridad de `asar` o `devTools: false`). No se compararon variantes.
- Si le pasa a un usuario real que abre desde el acceso directo. Las pruebas lanzan el `.exe` por programa, con `USERPROFILE` cambiado.
- Si el problema es de la app o del método de prueba, que maneja la ventana con Automatización de UI y capturas.

Una hipótesis, sin probar: un problema de dibujado de Chromium con una ventana que no está en primer plano.

## Lo que quedó sin verificar

- La revisión independiente de T-65 no se completó: los parámetros fuera de la ficha (`--renderer-cmd-prefix`, `--gpu-launcher`, `--no-sandbox`, `--js-flags`, `--load-extension`), qué fusible causa el blanco y la repetición con más arranques.
- Actualizar encima de 0.1.0 instalada, el asistente de instalación, `Ctrl+Shift+I` a mano y `npm run dev`.
- Los límites de siempre: computadora limpia, sin internet y aviso de Windows ante un ejecutable sin firma.

## Cómo seguir

1. Decidir cómo medir el blanco de forma confiable. La prueba actual abre muchas ventanas, deja la máquina ocupada y puede alterar lo que mide. Alternativas: un arranque más simple sin Automatización de UI, o que Gabriel abra la app a mano unas 20 veces desde un acceso directo.
2. Comparar variantes con una sola diferencia cada una y suficientes arranques (al menos 100 por variante).
3. Si el blanco es de T-65, probar como arreglo mostrar la ventana al estar lista, y repetir la medición.
4. Completar la verificación independiente y la prueba manual de Gabriel.
5. Recién entonces: PR de T-65, y T-50 parte del instalador 0.1.1.

Los guiones de prueba están en la carpeta temporal de la sesión y pueden desaparecer; lo importante está descrito arriba.

## Decisión pendiente

Los parámetros de Chromium fuera de la ficha (`--renderer-cmd-prefix`, `--gpu-launcher`, `--no-sandbox`) podrían permitir ejecutar código ajeno. Hay que probarlos y decidir si se abre una tarea.
