# Progreso de la plataforma de dos lados

Este documento permite seguir sin preguntarle nada a Gabriel. Se actualiza en cada commit. Encargo completo: 23 de diciembre de 2026.

## Estado

| Etapa | Estado | Dónde |
|---|---|---|
| 1. ADR, modelo de datos y contratos | Integrada (PR 133, y PR 134 con la prueba de humo) | `docs/adr/0003…`, `src/shared/platform/`, migración 5 |
| 2. Servidor | Integrado (PR 135), verificado en tres pasadas | `src/server`, `scripts/plataforma.mjs`, `docs/plataforma/servidor.md` |
| 2. Sincronización del escritorio | Integrada (PR 136), verificada en dos pasadas; migración 6 | `src/main/platform` |
| 2 y 4. App del cliente | Funciona contra el servidor real; se corrigen los hallazgos de la verificación (almacenamiento lleno y otros) | rama `feat/app-cliente`, `src/client` |
| 2 y 4. Pantallas del coach | Funcionan contra lo real; se corrigen los hallazgos (estados sin confirmar, ex cliente, quitar la última rutina) | rama `feat/pantallas-coach`, `src/renderer/src/platform` |
| 3. Cuerpo con un músculo y un ejercicio final | En construcción: modelo y animación en una rama, visor en otra | ramas `feat/cuerpo-3d` (`tools/3d`, `src/body-assets`) y `feat/visor-3d` (`src/body`) |
| 5. Resto de músculos y ejercicios | Falta | |
| 6. Pulido, rendimiento y errores | Falta | |

Cada rama tiene su worktree en `.claude/worktrees/`.

## Orden de lo que falta

1. Terminar las correcciones de `feat/app-cliente` y `feat/pantallas-coach`, verificarlas de nuevo e integrarlas.
2. Integrar `feat/cuerpo-3d` y `feat/visor-3d`, y conectar el visor en las dos apps.
3. Sumar el resto de los ejercicios; los que no alcancen la calidad no se muestran.
4. Pulido, mediciones y casos de error.
5. Prueba completa con Playwright en `e2e/`, en escritorio y celular.

## Cómo volver atrás

La etiqueta `antes-plataforma-cliente` marca `main` antes de todo esto (commit `1621eda`). La app copia la base antes de aplicar las migraciones 5 y 6 (`datos.db.desde-v4-…bak`). Una base en versión 5 o 6 no abre en una versión anterior: hay que restaurar esa copia.

## Decisiones tomadas en nombre de Gabriel

| Decisión | Motivo |
|---|---|
| Una publicación completa por cliente, con revisión, y no tablas sincronizadas | El servidor solo tiene lo que ese cliente puede ver: menos código de permisos y nada que filtrar |
| Servidor propio con Node y SQLite | Corre en esta computadora sin instalar ni crear cuentas |
| Invitación de 72 horas y 3 dispositivos | En iPhone el navegador y la app instalada no comparten sesión |
| Con el acceso apagado quedan el cuerpo y las plantillas | No se asocian a ninguna persona, así que D18 no las toca |
| La migración 5 no siembra filas | El arranque cifrado cuenta filas para saber si hay datos; una fila sembrada le hacía borrar una copia de seguridad |
| Un acceso que el servidor conoce y la base no, se muestra y no se retira solo | Abrir un respaldo viejo en otra computadora dejaría afuera a clientes reales |
| Pasar a ex cliente no retira el acceso | Lo decide el coach |
| Pedir el borrado o la copia no exige aceptar el texto | Nadie tiene que aceptar para poder irse; confirmarlo con D18 |

## Problemas conocidos

- El repositorio es público: modelos, capturas e historial quedan a la vista.

## Comandos

`npm run humo` compila, abre la app en una carpeta temporal y recorre sus secciones. Los demás son los del `CLAUDE.md`. El comando único llega con la etapa 2.
