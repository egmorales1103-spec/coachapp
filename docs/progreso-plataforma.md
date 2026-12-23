# Progreso de la plataforma de dos lados

Este documento permite seguir sin preguntarle nada a Gabriel. Se actualiza en cada commit. Encargo completo: 23 de diciembre de 2026.

## Estado

| Etapa | Estado | Dónde |
|---|---|---|
| 1. ADR, modelo de datos y contratos | En PR | `docs/adr/0003…`, `src/shared/platform/`, migración 5 |
| 2. Invitar, asignar rutina y verla | Falta | `src/server`, `src/client`, `src/main/platform` |
| 3. Cuerpo con un músculo y un ejercicio final | En curso | rama `feat/cuerpo-3d` |
| 4. Entrenamiento, dietas, planes y cobros | Falta | |
| 5. Resto de músculos y ejercicios | Falta | |
| 6. Pulido, rendimiento y errores | Falta | |

## Orden de lo que falta

1. Servidor (`src/server`): rutas de `src/shared/platform/api.ts`, permisos y pruebas.
2. Escritorio, proceso principal (`src/main/platform`): programas, accesos, publicación y sincronizador.
3. App del cliente (`src/client`) y pantallas del coach (`src/renderer/src/platform`).
4. Visor 3D (`src/body`) sobre los modelos de `src/body-assets`.
5. Prueba completa con Playwright en `e2e/`, en escritorio y celular.

## Cómo volver atrás

La etiqueta `antes-plataforma-cliente` marca `main` antes de todo esto (commit `1621eda`). La app copia la base antes de aplicar la migración 5 (`datos.db.desde-v4-…bak`). Una base en versión 5 no abre en una versión anterior: hay que restaurar esa copia.

## Decisiones tomadas en nombre de Gabriel

| Decisión | Motivo |
|---|---|
| Una publicación completa por cliente, con revisión, y no tablas sincronizadas | El servidor solo tiene lo que ese cliente puede ver: menos código de permisos y nada que filtrar |
| Servidor propio con Node y SQLite | Corre en esta computadora sin instalar ni crear cuentas |
| Invitación de 72 horas y 3 dispositivos | En iPhone el navegador y la app instalada no comparten sesión |
| Con el acceso apagado quedan el cuerpo y las plantillas | No se asocian a ninguna persona, así que D18 no las toca |
| La migración 5 no siembra filas | El arranque cifrado cuenta filas para saber si hay datos; una fila sembrada le hacía borrar una copia de seguridad |

## Problemas conocidos

- El repositorio es público: modelos, capturas e historial quedan a la vista.

## Comandos

Por ahora, los del `CLAUDE.md`. El comando único llega con la etapa 2.
