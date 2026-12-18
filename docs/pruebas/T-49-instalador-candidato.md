# T-49 — Instalador candidato 0.1.0

Fecha: 17 dic 2026 · Máquina: la de desarrollo (Windows 11 Home 10.0.26300, AMD Ryzen 7 7730U, 14 GB de RAM) · Electron 45.4.1

> **ADVERTENCIA: este instalador no se probó en una computadora limpia ni sin internet de verdad.**
> Se cerró T-49 así por decisión de Gabriel (17 dic 2026), porque no hay otra computadora disponible. No se cumplen los criterios de la ficha. **No se entrega a un coach real hasta completar lo de la sección «Sin probar».**

## Instalador

| Dato | Valor |
|---|---|
| Archivo | `C:\dev\coachapp-instaladores\0.1.0\CoachDesk Setup 0.1.0.exe` (fuera del repo) |
| Tamaño | 122 620 680 bytes |
| SHA-256 | `ca687338e59bb3cbfd404cd2a034b9b25d6130b1f2e2a99c7a1465e12030c706` |
| Commit | `d121198` (árbol `1c6e32b`), rama `chore/version-0-1-0` |
| Firma | Sin firma (D17) |

`npm run verificar` en ese commit: 82 archivos y 2869 pruebas, build correcto.

## Cómo se probó

Instalación silenciosa en una carpeta temporal, sin administrador. La app corrió desde una copia del instalado con un arranque que cambia `appData` a otra carpeta temporal y reemplaza los diálogos nativos de carpeta y de error. Contraseña, desbloqueo y elegir carpeta se hicieron en la interfaz; plan, contacto, conversión y pago, por `window.api`. Datos inventados. Al terminar se desinstaló y `%APPDATA%\coachapp` y `coachapp-dev` quedaron sin cambios.

## Resultados

| Paso de la ficha | Resultado |
|---|---|
| Huella y contenido del paquete | Pasó: sin `.env`, bases, pruebas ni código fuente; un solo binario de SQLite |
| Instalar sin administrador | Pasó (silencioso): accesos directos y «CoachDesk 0.1.0» |
| Abrir y crear la contraseña | Pasó: base cifrada y archivo `.clave` |
| Carpeta de respaldo | Pasó con una carpeta local, no una USB |
| Plan, contacto, conversión y pago | Pasó: Inicio muestra ₡25 000; repetir no duplica |
| Cerrar, abrir y contraseña incorrecta | Pasó, sin reiniciar la computadora |
| Contraseña de 9 caracteres | Pasó: no deja continuar |
| `COACHDESK_DATOS_FICTICIOS=1` | Pasó: no carga datos ficticios |
| Abrir dos veces | Pasó: se enfoca la ventana abierta |
| Carpeta de respaldo ausente (renombrada) | Pasó: abre, avisa y conserva las copias |
| `datos.db` bloqueada por otro proceso | Pasó: mensaje claro y datos intactos |
| Instalar con la app abierta | Pasó en silencioso: cierra la app y los datos siguen |
| `errores.log` | Pasó: no existe tras el recorrido normal; la única línea fue la del bloqueo provocado |

### scrypt y desbloqueo (N = 2^17)

| Medida | Cinco corridas (ms) | Mediana |
|---|---|---|
| scrypt con el ejecutable instalado | 480, 454, 456, 453, 454 | 454 |
| Desbloqueo desde la interfaz | 521, 543, 537, 538, 568 | 538 |

Bajo el umbral de 1,5 s, pero en la máquina de desarrollo. No dice nada sobre la computadora de un coach.

### Red

Con la red de Chromium bloqueada, y también sin bloquearla, los únicos sockets de los procesos de la app fueron los del puerto de depuración abierto para la prueba. Es un muestreo periódico, no cubre las consultas DNS de Windows ni el proceso principal con el bloqueo, y no se ejercitó WhatsApp. **No equivale a probar sin internet.**

## Sin probar

- Computadora limpia: puede faltar una librería que la de desarrollo sí tiene.
- Internet cortado de verdad.
- Aviso de Windows al abrir un archivo descargado (SmartScreen y Control inteligente de aplicaciones).
- El instalador con ventanas, incluido el aviso de app abierta y cancelar a la mitad.
- Corte de la instalación durante la copia de archivos.
- Reiniciar la computadora y usar una USB real.
- Desinstalar y reinstalar con datos en la ubicación real.

## Observaciones

| # | Qué | Estado |
|---|---|---|
| 1 | Al desinstalar queda `%LOCALAPPDATA%\coachapp-updater\installer.exe` (123 MB). No tiene datos del coach | Pendiente de decidir |
| 2 | El paquete lleva de más archivos de la dependencia `node-addon-api` (encabezados y scripts) | Pendiente de decidir |
| 3 | El ejecutable acepta `--remote-debugging-port` y `ELECTRON_RUN_AS_NODE`: otro programa del mismo usuario podría lanzarlo así. Para el cifrado, importa si el coach desbloquea una app lanzada de ese modo | Pendiente de decidir |
| 4 | Sin ícono propio: sale el de Electron | Esperado |

## Qué falta para quitar la advertencia

En una computadora con Windows donde nunca se haya desarrollado, con la red apagada, hacer los 10 pasos de la [ficha](../tareas/T-49-instalador-candidato.md). T-51 necesita esa misma computadora.
