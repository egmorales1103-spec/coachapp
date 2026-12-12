# T-42 — Librería cifrada en la app empaquetada

Fecha: 12 dic 2026 · Máquina: Windows 11, Node 24.22.3, Electron 45.4.1 · Paquete: `better-sqlite3-multiple-ciphers` 13.2.0

## Qué se probó

1. `npm run instalador` genera `dist\CoachDesk Setup 0.0.1.exe` y `dist\win-unpacked`.
2. Contenido del paquete: `app.asar.unpacked\node_modules\better-sqlite3-multiple-ciphers\prebuilds\` trae solo `win32-x64.node` (2 458 624 bytes). Ni `deps` ni `src` viajan. `npmRebuild: false` se mantiene y no se compiló nada.
3. El ejecutable empaquetado (`CoachDesk.exe`) se lanzó de verdad. Para no tocar `%APPDATA%`, se hizo una copia de `win-unpacked` en una carpeta temporal y se agregó un archivo mínimo (`resources\app\shim.js`) que ejecuta `app.setPath('appData', <carpeta temporal>)` y después carga el `app.asar` original renombrado a `real.asar`. El código de la app, el asar y el binario son los del paquete.
4. El mismo ejecutable corrido como Node (`ELECTRON_RUN_AS_NODE=1`) con un script que carga el módulo desde `real.asar`.

## Resultados

App empaquetada (paso 3): el proceso siguió vivo 8 segundos, creó `<temporal>\coachapp\datos.db` (90 112 bytes, con `-wal` y `-shm`) y `%APPDATA%\coachapp` no existe después de la prueba. Se cerró solo ese proceso por su número. Leída con el módulo empaquetado: `user_version` 4 y 9 tablas (las cuatro migraciones aplicadas).

Ejecutable como Node (paso 4), salida real:

```
electron 45.4.1 node 24.22.3
sqlite_version 3.54.1
plaintext in file false
open with key: NOMBREINVENTADO
open copy with key: NOMBREINVENTADO
wrong key: ERR SQLITE_NOTADB
no key: ERR SQLITE_NOTADB
copy no key: ERR SQLITE_NOTADB
```

Esquema SQLCipher 4 (`cipher = 'sqlcipher'`, `legacy = 4`, clave cruda de 32 bytes con `key = "x'<64 hex>'"`), en modo WAL y con `VACUUM INTO`: la copia queda cifrada y solo abre con la misma clave.

## Tamaños y versión

| | Antes (better-sqlite3 13.2.0) | Después |
|---|---|---|
| Binario `win32-x64.node` | 2 021 888 bytes | 2 458 624 bytes (+436 736) |
| Instalador | 122 240 791 bytes (generado el 22 nov, con código anterior) | 122 599 452 bytes |
| Versión de SQLite | 3.54.1 | 3.54.1 |

El instalador «antes» es el que había en `dist` del árbol principal, de una compilación vieja: sirve de orden de magnitud, no de comparación exacta. La diferencia atribuible a la librería es la del binario.

## Decisión: base cifrada abierta sin clave

`wrong-key-or-corrupt` solo se lanza cuando a `openDatabase` se le pasó una clave. Sin clave, un archivo que SQLite no reconoce (sea basura o una base cifrada) da el error crudo de siempre (`file is not a database`), que `describeStartupError` muestra con el mensaje genérico. Así el comportamiento sin clave no cambia. T-44 decidirá qué le dice al coach cuando encuentre una base cifrada sin clave.

## Pendiente (Gabriel)

Instalar el instalador real, abrir la app y comprobar que sus datos de prueba siguen ahí.
