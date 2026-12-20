# T-65: fusibles de Electron e integridad de asar

## Qué se construyó
La app instalada ya no se puede abrir en modo de depuración ni usar como si fuera Node.
Si alguien cambia su código dentro del paquete, no arranca.
En desarrollo todo sigue igual.

## El flujo al abrir la app instalada
1. Windows ejecuta `CoachDesk.exe`. Electron mira sus fusibles: ignora `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` e `--inspect`.
2. Busca el código solo en `app.asar` y compara su huella con la guardada dentro del ejecutable.
3. El proceso principal revisa los parámetros. Con `--remote-debugging-port` o `--remote-debugging-pipe` anota una línea en `errores.log` y sale.
4. Si no, abre la ventana sin herramientas de desarrollo.

## Archivos
- `electron-builder.config.ts`: los cinco fusibles.
- `src/main/security/debug-launch.ts`: decide si el arranque es de depuración.
- `src/main/index.ts`: sale antes de pedir el candado de instancia única; `devTools` solo en desarrollo.
- `tests/packaged-hardening.test.ts`: parámetros, arranque empaquetado y configuración.

## Conceptos nuevos
- **Fusible:** un interruptor escrito dentro del ejecutable de Electron al construir el instalador. No se puede cambiar con parámetros ni variables de entorno.
- **asar:** un solo archivo que junta el código de la app, parecido a un zip sin comprimir.
- **Integridad de asar:** el ejecutable guarda la huella del índice de ese archivo, y el índice guarda la huella de cada archivo. Al leerlos se comparan.
- **Puerto de depuración:** una puerta de red local que deja a otro programa ejecutar código dentro de la app.

## Por qué así
- No hay fusible para el puerto de depuración, así que lo revisa el código, antes de `app.whenReady()`, que es cuando Chromium abriría el puerto.
- Se miran los parámetros de dos formas: `app.commandLine.hasSwitch` (lo que entendió Chromium) y el texto recibido, con `--`, `-` o `/` y sin distinguir mayúsculas.
- El registro no incluye la línea de comandos porque puede traer rutas con el nombre de la persona.

## Qué podría romperse
- Un programa legítimo que agregue esos parámetros haría que la app no abra, sin aviso.
- Un fusible mal puesto deja la app sin abrir, y las pruebas automáticas no usan el paquete.
- Quien pueda escribir en la carpeta de la app todavía puede reemplazar el ejecutable entero.

## Autoevaluación
1. ¿Por qué el puerto de depuración no se cierra con un fusible?
2. ¿Qué pasa si alguien cambia una letra del código dentro de `app.asar`?
3. ¿Qué parte de la app queda fuera de la integridad?

**Respuestas:** 1. Electron no ofrece ese fusible; lo abre Chromium al leer el parámetro. 2. La huella no coincide y la app no arranca. 3. El binario de SQLite, que va en `app.asar.unpacked`.

## Agregado al cerrar (20 dic 2026): la ventana en blanco que no era un error
- **Qué pasó:** la prueba automática a veces capturaba la ventana de 0.1.1 en blanco, y pareció que T-65 rompía algo.
- **Causa:** Chromium no dibuja una ventana tapada por otra, para ahorrar trabajo (*oclusión*). La prueba capturaba con `PrintWindow` ventanas que habían quedado detrás. 0.1.1 arranca un poco más lento por la integridad y quedaba detrás más veces.
- **Cómo se confirmó:** se tapó la app a propósito con una ventana gris, en las dos versiones: 20 de 20 en blanco tapadas y 0 en la pantalla real.
- **Lección:** antes de culpar a un cambio, repetí la misma situación con la versión anterior, y medí lo que ve la persona, no un atajo.

**Pregunta 4.** ¿Por qué una ventana de Electron capturada detrás de otra puede salir en blanco aunque la app esté bien?
**Respuesta 4.** Porque Chromium no la dibuja mientras la cree tapada; se pinta apenas queda a la vista.
