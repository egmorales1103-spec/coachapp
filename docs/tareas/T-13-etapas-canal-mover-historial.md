# Ficha de tarea — T-13: regla pura de etapas y canal para mover, con historial

Estado: **borrador para aprobar** · CRM: CDESK-30 · Entrega 1 · Tamaño M (una sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (regla de negocio)

## Objetivo

Una regla pura que diga **qué cambios de etapa se permiten** (D21, D10, D8) y un canal que **mueva** un contacto y **guarde el cambio en el historial** en la misma transacción. Sin membresía no se pasa a cliente: eso solo lo hace la conversión (T-19).

## Depende de

- T-10 integrada (tabla `contact_stage_changes`).
- D21 aprobada; D8 y D10 de la ficha.
- Contrato de canales de T-08.
- Puede ir en paralelo con T-11 o con T-14, pero si dos tareas tocan `src/shared/ipc.ts`, se integra una primero.
- La usan T-15 (pipeline), T-19 (conversión) y T-29 (cierre de membresía).

## Punto de entrada

- Regla pura nueva en `src/shared/rules/stage.ts`, exportada desde `src/shared/rules/index.ts`: `canChangeStage(from, to): Result<void>` y la lista de destinos permitidos desde cada etapa (para que la pantalla no muestre botones imposibles).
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

## Decisiones de diseño a confirmar antes de programar

1. **¿Desde dónde se pasa a `perdido`?** Recomendado desde `lead`, `contactado` y `negociando`. ¿Y un `cliente` o `ex_cliente` a `perdido`? Recomendado **no**. *Suposición: no está escrito en D21.* **Decide Gabriel.**
2. **Cómo T-19 y T-29 usan la regla:** recomendado que `canChangeStage` reciba un motivo (`'manual' | 'conversion' | 'membership-closed'`), y que solo `conversion` permita `→ cliente` y solo `membership-closed` permita `cliente → ex_cliente`.
3. **Seguimiento pendiente al pasar a perdido:** D23 dice que los perdidos no cuentan como atrasados, así que no hace falta cerrarlo. Recomendado dejarlo como está. *Suposición.*

## Riesgos

- Que la pantalla tenga su propia lista de transiciones y se desincronice: usa la que exporta la regla.
- Fecha de hoy en UTC en vez de local (mismo riesgo que T-08).
