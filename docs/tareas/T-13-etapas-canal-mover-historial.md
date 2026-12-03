# Ficha de tarea — T-13: regla pura de etapas y canal para mover, con historial

Estado: **aprobada (2 dic 2026)** · CRM: CDESK-30 · Entrega 1 · Tamaño M (una sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (regla de negocio)

## Objetivo

Una regla pura que diga **qué cambios de etapa se permiten** (D21, D10, D8) y un canal que **mueva** un contacto y **guarde el cambio en el historial** en la misma transacción. Sin membresía no se pasa a cliente: eso solo lo hace la conversión (T-19).

## Depende de

- T-10 integrada (tabla `contact_stage_changes`).
- D21 aprobada; D8 y D10 de la ficha.
- Contrato de canales de T-08.
- Puede ir en paralelo con T-11 o con T-14, pero si dos tareas tocan `src/shared/ipc.ts`, se integra una primero.
- La usan T-15 (pipeline), T-19 (conversión) y T-29 (cierre de membresía).

## Punto de entrada

- Regla pura nueva en `src/shared/rules/stage.ts`, exportada desde `src/shared/rules/index.ts`: `canChangeStage(from, to, reason): Result<void>` y la lista de destinos permitidos desde cada etapa (para que la pantalla no muestre botones imposibles).
- Canal `contacts:changeStage` en `src/main/contacts/handlers.ts`.
- Pruebas: `tests/rules-stage.test.ts` (tabla completa 6 × 6) y `tests/contacts-stage.test.ts`.

## Alcance

Entra:
- Entre `lead`, `contactado` y `negociando`: se puede saltar y retroceder (D21).
- De `lead`, `contactado` o `negociando` a `perdido`: permitido. *Suposición: D21 no lo dice explícito; ver decisión 1.*
- De `perdido` o `ex_cliente` solo a `contactado` o `negociando` (reingreso, D10).
- A `cliente`: **rechazado** por este canal con un mensaje que explica que se hace al convertir (D8, T-19).
- De `cliente` a `ex_cliente`: **rechazado** por este canal; ocurre al cerrar la última membresía (T-29).
- Mover a la misma etapa: rechazado sin escribir nada.
- El canal actualiza `contacts.stage` e inserta la fila de historial (de, a, fecha de hoy local) en **una sola transacción**.
- La regla se exporta para que T-19 y T-29 la usen con su propio permiso para `cliente` y `ex_cliente`. Ver decisión 2.

No entra:
- Pantalla del pipeline (T-15).
- Conversión a cliente (T-19) y cierre de membresía (T-29).
- Seguimientos (T-14). Si al pasar a `perdido` hay un seguimiento pendiente, ver decisión 3.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea.

Caso normal
- `lead → negociando`, `negociando → lead`, `contactado → perdido`: permitidos; el contacto cambia y el historial tiene una fila nueva con la fecha de hoy.
- `perdido → contactado` y `ex_cliente → negociando`: permitidos (reingreso), el historial anterior se conserva.
- La tabla 6 × 6 de la regla coincide con la tabla de esta ficha.

Dato inválido o faltante
- `lead → cliente` por este canal: rechazado con el mensaje de D8; nada cambia.
- `perdido → lead` o `perdido → cliente`: rechazado.
- Etapa desconocida, `id` inexistente o entrada que no es objeto: `ok: false` con mensaje claro.
- Mover a la misma etapa: rechazado, sin fila en el historial.

Servicio externo caído
- Si falla la inserción del historial (simulada), la etapa del contacto **no** cambia: la transacción se deshace.
- Disco lleno o base de solo lectura: mensaje claro y nada cambia.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio y la tabla completa de transiciones.
- Verificador independiente: recibe solo esta ficha, arma su propia tabla 6 × 6 y la compara con la regla; intenta pasar a cliente sin membresía.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas, rama `feat/etapas-contacto`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte si hay conceptos nuevos (máquina de estados, transacción con dos escrituras).

## Decisiones de diseño

Aprobadas por Gabriel el 2 dic 2026:

1. **A `perdido` solo desde `lead`, `contactado` y `negociando`.** `cliente` y `ex_cliente` nunca pasan a `perdido`; el canal lo rechaza con `stage-client-cannot-be-lost` («Un cliente o ex cliente no pasa a perdido.»).
2. **`canChangeStage(from, to, reason)` recibe un motivo `'manual' | 'conversion' | 'membership-closed'`.** Cada motivo habilita **solo** su transición: `conversion` permite únicamente `→ cliente` (desde `lead`, `contactado` o `negociando`), `membership-closed` permite únicamente `cliente → ex_cliente`, y `manual` permite el resto de la tabla. Ningún motivo habilita las transiciones de otro (confirmado por Gabriel el 2 dic 2026). El canal `contacts:changeStage` usa siempre `manual`. Hay una única tabla de transiciones exportada (`STAGE_TRANSITIONS`), de la que también sale la lista de destinos permitidos (`allowedNextStages`).
3. **Al pasar a `perdido` el seguimiento pendiente queda como está** (D23: los perdidos no cuentan como atrasados).

Tabla resultante (fila = desde, columna = hacia; M = manual, C = conversión, E = cierre de membresía, — = rechazado):

| desde \ hacia | lead | contactado | negociando | cliente | ex_cliente | perdido |
|---|---|---|---|---|---|---|
| lead | — | M | M | C | — | M |
| contactado | M | — | M | C | — | M |
| negociando | M | M | — | C | — | M |
| cliente | — | — | — | — | E | — |
| ex_cliente | — | M | M | — | — | — |
| perdido | — | M | M | — | — | — |

La tabla se consulta solo con propiedades propias (`Object.hasOwn`): una propiedad agregada a `Object.prototype` no habilita transiciones.

## Acuerdos de cierre (2 dic 2026)

- El PR queda en unas 750 líneas, de las cuales unas 133 son código y el resto pruebas (tabla 6 × 6 × motivos y casos de cada criterio). Gabriel acepta el tamaño así, sin dividir.
- El registro de errores de la base (guardar la causa técnica de `stage-change-failed` sin datos personales) queda para T-47.

## Riesgos

- Que la pantalla tenga su propia lista de transiciones y se desincronice: usa la que exporta la regla.
- Fecha de hoy en UTC en vez de local (mismo riesgo que T-08).
