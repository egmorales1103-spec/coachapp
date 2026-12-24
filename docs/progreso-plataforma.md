# Progreso de la plataforma de dos lados

Este documento permite seguir sin preguntarle nada a Gabriel. Se actualiza en cada commit. Encargo completo: 23 de diciembre de 2026.

## Estado

Todo está en `main`. La etapa 6 y la prueba completa se cerraron con las PR 140 y 141.

| Etapa | Estado | Dónde |
|---|---|---|
| 1. ADR, modelo de datos y contratos | PR 133 y 134 | `docs/adr/0003…`, `src/shared/platform/`, migración 5 |
| 2. Servidor | PR 135, verificado en tres pasadas | `src/server`, `scripts/plataforma.mjs`, `docs/plataforma/servidor.md` |
| 2. Sincronización del escritorio | PR 136; migración 6 | `src/main/platform` |
| 2 y 4. App del cliente | PR 137 | `src/client`, `e2e/client`, `e2e/client-platform` |
| 2 y 4. Pantallas del coach | PR 138 | `src/renderer/src/platform`, `e2e/coach`, `e2e/platform` |
| 3 y 5. Cuerpo 3D: 29 músculos y 14 ejercicios | PR 139 | `src/body`, `src/body-assets`, `tools/3d`, `e2e/viewer` |
| Recorrido completo y cambio de servidor | PR 140; migración 7 | `e2e/complete` |
| 6. Pulido, rendimiento y uso sin internet | PR 141 | `docs/plataforma/rendimiento-3d.md` |

## Lo que falta, en orden

1. Probar en un celular real (Android e iPhone) y con un lector de pantalla.
2. Decidir D18 y D32 con un abogado. Hasta entonces el acceso de clientes sigue apagado fuera de desarrollo.
3. Publicar el servidor con HTTPS. Sin eso, en un celular no se instala la app ni funciona sin conexión.
4. Probar el instalador de Windows con esta versión.
5. Pulir el modelo 3D: pliegue de la axila con los brazos arriba, mancha del dorsal en el nivel medio y tendones internos de la rodilla (`docs/cuerpo-3d/progreso.md`).
6. Actualizar `docs/diseno.md` y `docs/ficha_arranque.md` con las pantallas y reglas de la plataforma.

## Cómo volver atrás

La etiqueta `antes-plataforma-cliente` marca `main` antes de todo esto (commit `1621eda`). La app copia la base antes de aplicar las migraciones 5, 6 y 7 (`datos.db.desde-v4-…bak`). Una base en versión 5, 6 o 7 no abre en una versión anterior: hay que restaurar esa copia.

## Decisiones tomadas en nombre de Gabriel

| Decisión | Motivo |
|---|---|
| Una publicación completa por cliente, con revisión, y no tablas sincronizadas | El servidor solo tiene lo que ese cliente puede ver: menos código de permisos y nada que filtrar |
| Servidor propio con Node y SQLite | Corre en esta computadora sin instalar ni crear cuentas |
| Invitación de 72 horas y 3 dispositivos | En iPhone el navegador y la app instalada no comparten sesión |
| Con el acceso apagado quedan el cuerpo y las plantillas | No se asocian a ninguna persona, así que D18 no las toca |
| La migración 5 no siembra filas | El arranque cifrado cuenta filas para saber si hay datos; una fila sembrada le hacía borrar una copia de seguridad |
| Un acceso que el servidor conoce y la base no, se muestra y no se retira solo | Abrir un respaldo viejo en otra computadora dejaría afuera a clientes reales |
| Cada conexión con un servidor guarda su credencial, su posición y a quién pudo dejar adentro, anotado antes de enviar (migración 7, base cifrada). Solo un retiro confirmado lo borra | Inscribirse otra vez crea un espacio vacío: el retiro respondería bien sin sacar a nadie |
| Pasar a ex cliente no retira el acceso | Lo decide el coach |
| Pedir el borrado o la copia no exige aceptar el texto | Nadie tiene que aceptar para poder irse; confirmarlo con D18 |

## Problemas conocidos

- El repositorio es público: modelos, capturas e historial quedan a la vista.
- Restaurar un respaldo anterior a una publicación, a una invitación o a la inscripción en un servidor hace olvidar esos accesos. En el servidor conectado reaparecen como «Accesos sin dueño»; en otro, o si la credencial se perdió, la app no tiene cómo saberlo.
- Si un servidor no vuelve, el retiro queda «sin confirmar». «Dejar de avisar» saca el aviso; no quita el acceso.
- El plazo de borrado (cinco días hábiles) es una propuesta sin confirmar: depende de D18 y D32, y no descuenta feriados.
- Un entrenamiento pausado no frena la descarga del 3D. Sin `navigator.connection` (Safari, Firefox) se descarga aunque la red sea lenta.
- En un celular, la instalación y el uso sin conexión piden HTTPS; en la red local sin HTTPS solo se puede mirar.
- «Dejar de avisar» vale para todas las conexiones sin confirmar de esa persona, aunque el diálogo hable de una. Por decidir si debe ser una por una.

## Comandos

| Comando | Para qué |
|---|---|
| `npm run plataforma` | Todo junto con datos ficticios: servidor, app del cliente y escritorio en una carpeta temporal |
| `npm run humo` | Compila, abre el escritorio y recorre sus secciones |
| `npm run humo:plataforma` | Recorrido del coach con Electron y servidor reales |
| `npm run e2e:visor` | El cuerpo 3D y los ejercicios, en el banco de pruebas del visor |
| `npm run e2e:cliente` | Recorrido de la app del cliente con servidor simulado |
| `npm run e2e:plataforma` | Recorrido del cliente con servidor y escritorio reales |
| `npm run e2e:completo` | Todo de punta a punta sin nada simulado, en 1366x768 y 390x844: coach, cliente, los 29 músculos, aislamiento, cortes, retiro y funciones previas. Tarda unos 20 minutos; deja capturas y video en `%TEMP%\coachdesk-recorrido` (o en `COACHDESK_CAPTURAS`) |
| `npm run verificar` | Tipos, lint, pruebas y build |
