# T-65: cerrar el modo de depuración

Fecha: 17 dic 2026. Máquina: la de desarrollo (Windows 11 Home 10.0.26300). Electron 45.4.1.

> **ADVERTENCIA: el instalador 0.1.1 no se probó en una computadora limpia ni sin internet.** No se ejecutó su asistente de instalación: se probó el contenido extraído de él.

## Instalador

| Dato | Valor |
|---|---|
| Archivo | `C:\dev\coachapp-instaladores\0.1.1\CoachDesk Setup 0.1.1.exe` (fuera del repo) |
| Tamaño | 122 621 081 bytes |
| SHA-256 | `39cac5427aa3f8f5026cd0d063549fe433469ed800a04ba8690586ac3f4ce342` |
| Commit | `4e05f2c` (árbol `272096d`), rama `feat/cerrar-modo-de-depuracion` |
| Firma | Sin firma (D17) |

`npm run verificar` en ese commit: 2894 pruebas y build correcto.

## Fusibles leídos de `CoachDesk.exe`

Con `getCurrentFuseWire` de `@electron/fuses` 1.8.0, que ya viene con `electron-builder`.

| Fusible | Estado |
|---|---|
| RunAsNode | apagado |
| EnableNodeOptionsEnvironmentVariable | apagado |
| EnableNodeCliInspectArguments | apagado |
| EnableEmbeddedAsarIntegrityValidation | encendido |
| OnlyLoadAppFromAsar | encendido |
| EnableCookieEncryption, GrantFileProtocolExtraPrivileges | sin cambios (decisión 4) |

## Cómo se prueba el paquete ahora

El arranque de T-42 y T-49 (agregar `resources\app` y correr el `.exe` como Node) ya no funciona. En su lugar se redirige el perfil de Windows solo para el proceso que se prueba:

1. Extraer el contenido del instalador con `7za x` en una carpeta temporal. No instala nada.
2. Crear `<perfil>\AppData\Roaming`, `<perfil>\AppData\Local` y `<perfil>\Desktop`.
3. Lanzar `CoachDesk.exe` con `USERPROFILE=<perfil>`. `appData` pasa a `<perfil>\AppData\Roaming` y los datos quedan en `<perfil>\AppData\Roaming\coachapp`.
4. Antes de confiar en la redirección en otra máquina, comprobar que `app.getPath('appData')` devuelve la ruta temporal. Depende de que la carpeta esté definida en el registro como `%USERPROFILE%\AppData\Roaming`.
5. La interfaz se maneja con Automatización de UI de Windows, lanzando con `--force-renderer-accessibility`. Los diálogos nativos, con mensajes a sus controles.

El ejecutable y sus fusibles son los que se entregan: no hizo falta una compilación de pruebas con los fusibles apagados.

Antes y después se listaron `%APPDATA%\coachapp` y `%APPDATA%\coachapp-dev` (nombres, tamaños y fechas): sin cambios.

## Puertas cerradas

Control: el contenido del instalador 0.1.0, con la misma redirección. Sirve para comprobar que cada método sí funciona.

| Caso | 0.1.0 (control) | 0.1.1 |
|---|---|---|
| `--remote-debugging-port=9333` | escucha en 9333 | sale con código 1 |
| `--remote-debugging-port 9333` | escucha en un puerto al azar | sale con código 1 |
| `--REMOTE-DEBUGGING-PORT=9333`, `--Remote-Debugging-Port=9333` | escucha en 9333 | sale con código 1 |
| `-remote-debugging-port=9333`, `/remote-debugging-port=9333` | escucha en 9333 | sale con código 1 |
| `--remote-debugging-port=0` | escucha en un puerto al azar | sale con código 1 |
| `--remote-debugging-pipe` con las tuberías conectadas | responde a `Browser.getVersion` | sale con código 1, sin respuesta |
| `ELECTRON_RUN_AS_NODE=1` con un script | ejecuta el script | abre la app; el script no corre |
| `--inspect`, `--inspect=9229`, `--inspect-brk=9229` | escucha en 9229 | abre la app; sin puertos |
| `NODE_OPTIONS=--inspect=9229` y `--require` | sin efecto (Electron empaquetado ya lo limita) | sin efecto |
| Parámetro inofensivo (`--disable-gpu`) | abre | abre |

- Intentando conectar a 9333 cada 5 ms desde el arranque: 0.1.1 salió a los 223 ms sin aceptar ninguna conexión; 0.1.0 aceptó 304 en 5 s.
- En cada rechazo no se creó `datos.db`, no hubo ventana ni `DevToolsActivePort`, y `errores.log` quedó con una línea sin línea de comandos ni rutas: `{"at":"…","version":"0.1.1","area":"startup","problem":"debugging-switch","name":"Error","code":null,"place":null,"repeated":0}`.
- Con la app abierta, un segundo arranque con el puerto sale con código 1 y la primera sigue igual, sin puertos.
- Con `errores.log` imposible de escribir (una carpeta con ese nombre), sale igual con código 1.

## Código alterado

| Alteración | 0.1.0 (control) | 0.1.1 |
|---|---|---|
| Proceso principal modificado dentro de `app.asar`, mismo encabezado | ejecuta el código ajeno | `ASAR Integrity Violation`, no abre |
| `app.asar` reempaquetado con código propio | ejecuta el código ajeno | falla la integridad del encabezado, no abre |
| JavaScript de la interfaz modificado dentro de `app.asar` | ejecuta la interfaz alterada | se cierra |
| Carpeta `resources\app` junto a `app.asar` | no se ejecuta | no se ejecuta |
| `app.asar` renombrado y carpeta `resources\app` | ejecuta el código ajeno | no abre |

El binario de SQLite va fuera de `app.asar` y la integridad no lo cubre. No se probó alterarlo.

## Uso normal en el paquete 0.1.1

Datos inventados.

| Paso | Resultado |
|---|---|
| Abrir datos creados con 0.1.0 y desbloquear | Pasó: ingresos de ₡25 000 y un contacto |
| Contraseña incorrecta | Pasó: «La contraseña no es correcta.» |
| Elegir carpeta y respaldar | Pasó: copia y archivo `.clave` |
| Agregar un contacto y restaurar la copia | Pasó: se reinicia sola, pide la contraseña y vuelve a haber un contacto |
| Crear la contraseña desde cero | Pasó: rechaza 9 caracteres, muestra el código, crea la base y el `.clave` y abre Inicio |

## Ventana en blanco

**Hallazgo abierto, sin explicar.** En 0.1.1 la ventana quedó en blanco algunas veces: la barra de título y el proceso de la interfaz existían, respondía, `errores.log` no registró nada y seguía en blanco a los 30 s. Cerrar y volver a abrir lo resolvió.

| Medición | 0.1.0 | 0.1.1 |
|---|---|---|
| Tanda de 20 arranques seguidos | 0 en blanco | 1 en blanco |
| Tanda de 30 arranques alternando versiones | 0 en blanco | 0 en blanco |
| Fuera de las tandas | ninguno visto | 2 vistos |

No se pudo reproducir a voluntad. Con 1 contra 0 en 50 arranques no se puede atribuir al cambio ni descartarlo. No se probó si restaurar o enfocar la ventana la recupera. **Conviene resolverlo o descartarlo antes de entregar el instalador.**

## Sin probar

- Computadora limpia, internet cortado y aviso de Windows ante un ejecutable sin firma.
- El asistente de instalación y la actualización encima de 0.1.0 instalada.
- `Ctrl+Shift+I` en la app instalada: solo hay una prueba automática de que la ventana se crea con `devTools: false`.
- `npm run dev` y `npm run dev:ficticio` a mano: el cambio no actúa sin empaquetar y lo cubren las pruebas.
- Otros parámetros de Chromium que no son de depuración (por ejemplo `--renderer-cmd-prefix` o `--no-sandbox`) quedan fuera de la ficha y no se probaron.

## Para Gabriel

1. Instalar encima de 0.1.0, entrar y ver los datos.
2. Con la app abierta, apretar `Ctrl+Shift+I`: no debe abrirse nada.
3. Abrirla varias veces y avisar si alguna queda en blanco.
