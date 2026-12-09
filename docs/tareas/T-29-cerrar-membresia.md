# Ficha de tarea — T-29: cerrar una membresía y preguntar si pasa a ex cliente

Estado: **aprobada (9 dic 2026), con todas las decisiones recomendadas** · CRM: CD-T-29 en `docs/plan_crm.json` · Entrega 2 · Tamaño M · Verificador independiente: **sí** · Revisión humana: **sí** (dinero y regla de negocio) · Aprobación previa: no (no hay migración: `closed_on` ya existe desde T-23)

## Objetivo

Que el coach **cierre una membresía** con fecha de hoy o anterior (D28), sin perder su deuda (D9), y que al cerrar la **última** membresía activa la app le **pregunte si la persona pasa a ex cliente** (D8). Al cerrar:
- se generan los cobros que falten hasta el cierre;
- se muestran los cobros **posteriores al cierre** y el coach elige cuáles anular, con motivo;
- los cobros anteriores al cierre quedan como están (pagados o adeudados).

Una membresía cerrada no se reabre: se abre otra (D28; cambiar de plan es cerrar y abrir, D6). Reglas y canales, sin pantalla (T-31).

## Depende de

- T-13 (etapas), T-24 (generación), T-27 (anular, con `voidCharge` sin transacción propia) integradas. D8, D9 y D28 aprobadas.
- Decisiones aprobadas por Gabriel el 9 dic 2026.
- Le siguen T-30 (reutiliza `findMembershipById` que crea esta tarea), T-31 (pantalla), T-34 (el ex cliente del conjunto ficticio).
- Puede ir **en paralelo con T-28**.

## Punto de entrada

- `canChangeStage(..., 'membership-closed')` en `src/shared/rules/stage.ts`: la transición `cliente → ex_cliente` ya existe y solo se permite con ese motivo.
- `voidCharge` en `src/main/charges/voids.ts` y `validateVoidReason` en `src/shared/rules/void-reason.ts` (T-27).
- `generateCharges` y `validateMembership` (T-16) para «generar hasta el cierre».
- `insertStageChange` y `updateContactStage` de `src/main/contacts/repository.ts` (como la conversión de T-19).
- Módulo `src/main/memberships/`: archivo nuevo `closing.ts` para la lógica del cierre (decisión 6); en `repository.ts`, `findMembershipById` y `closeMembership`; `MEMBERSHIP_COLUMNS` y el tipo `Membership` de `src/shared/membership.ts` suman `closed_on`.
- Pruebas: `tests/membership-closing.test.ts`.

## Alcance

Entra:
- **Regla pura** `validateClosingDate(closedOn, startOn, today)` en `src/shared/rules/membership.ts`: fecha obligatoria y real, **no posterior a hoy** (D28). Sin tope contra el inicio (decisión 4 de T-23: cerrar antes de empezar es cancelar).
- **`memberships:previewClose`** `{ membershipId, closedOn }`, solo lectura:
  - valida y revisa que la membresía exista y esté activa;
  - devuelve los cobros que se **generarían** hasta el cierre, los cobros **posteriores** al cierre (existentes y que se generarían, ver decisión 1) con su estado, la **deuda** que queda (cobros pendientes y vencidos con fecha límite hasta el cierre, con su total), y si es la **última membresía activa** de un contacto que está en «cliente» (`asksFormerClient`).
- **`memberships:close`** `{ membershipId, closedOn, voidChargeIds, voidReason, becomeFormerClient, expectedPosteriorChargeIds }`. En **una transacción `immediate`**:
  1. valida la entrada (ids enteros positivos, lista sin repetidos, motivo con `validateVoidReason` **solo si** se anula algo, `becomeFormerClient` booleano);
  2. lee la membresía; si no existe, `membership-not-found`; si ya está cerrada, `membership-already-closed` (decisión 5);
  3. genera los cobros que falten hasta el cierre (decisión 1) con `INSERT` simple;
  4. calcula los posteriores y los compara con `expectedPosteriorChargeIds` de la vista previa; si cambiaron, `posterior-charges-changed` sin escribir nada (como `charge-count-changed` de T-19);
  5. revisa que cada id de `voidChargeIds` sea un posterior de **esta** membresía y que no esté pagado ni anulado; si no, `void-charge-not-allowed` sin escribir nada (decisión 2);
  6. `UPDATE memberships SET closed_on = ? WHERE id = ? AND closed_on IS NULL`, exigiendo una fila;
  7. anula los elegidos con `voidCharge(db, id, motivo, hoy)`, dentro de la misma transacción; si alguno devuelve un rechazo, se lanza un error y se deshace todo;
  8. si `becomeFormerClient` es verdadero: exige que no quede ninguna otra membresía activa y que el contacto esté en «cliente» (`canChangeStage(cliente, ex_cliente, 'membership-closed')`); cambia la etapa y anota el historial; si no se cumple, `former-client-not-allowed` sin escribir nada;
  9. devuelve la membresía cerrada, los cobros generados y anulados, y el contacto.
- **`contacts:becomeFormerClient`** `{ contactId }` (decisión 3): para pasar a ex cliente **después** del cierre (D28 «se puede pasar a ex cliente después»). Solo si está en «cliente» y no tiene membresías activas; la regla `canChangeStage` exige el motivo `membership-closed` y el cambio queda en el historial de etapas (la tabla no guarda el motivo, como en T-19; decisión del PM del 9 dic 2026).
- `memberships:listForContact` devuelve `closed_on` de cada membresía.
- Errores: `membership-id-invalid`, `membership-not-found`, `membership-already-closed`, `closed-on-required`, `date-format`, `date-invalid`, `closed-on-future`, `void-charge-ids-invalid`, `void-charge-not-allowed`, `posterior-charges-changed`, `former-client-not-allowed`, los de `validateVoidReason`, `closing-failed`.

No entra:
- Pantalla de cierre y de deuda (T-31).
- Reabrir una membresía (D28: no se reabre).
- Anular un pago de un cobro posterior desde el cierre (decisión 2): primero se anula el pago con T-27.
- Motivo del cierre (decisión 4 de T-23: `closed_on` sin motivo).
- Cerrar varias membresías a la vez.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Ningún nombre, monto ni motivo en logs o errores técnicos.

Caso normal
- Membresía desde el 15 de septiembre, hoy 8 de diciembre, con cobros de septiembre a diciembre. Cerrar hoy: diciembre (vence el 15) es **posterior**; septiembre a noviembre quedan como deuda o pagados. Si el coach elige anular diciembre, queda anulado con su motivo; los demás no cambian.
- Cerrar con fecha pasada (30 de noviembre): diciembre es posterior; noviembre (vence el 15) no.
- Cerrar sin anular nada: los posteriores siguen pendientes o vencidos y cuentan como deuda (D9).
- Cerrar antes del inicio (inicio futuro): la membresía queda cerrada; sus cobros, si los hay, aparecen como posteriores.
- Última membresía activa de un cliente: la vista previa dice `asksFormerClient: true`; con `becomeFormerClient: true` pasa a ex cliente, con el cambio anotado en el historial de etapas (regla `membership-closed`); con `false` sigue en «cliente» y después puede pasar con `contacts:becomeFormerClient`.
- Con otra membresía activa: `asksFormerClient: false`.
- Después de cerrar, la generación al abrir (T-24) y el vigilante (T-25) no crean cobros nuevos para esa membresía.
- Con una membresía cerrada del mismo plan, la conversión puede crear otra (índice parcial de T-23).
- La deuda de la membresía cerrada sigue en `memberships:listForContact` y se puede pagar (T-26).

Dato inválido o faltante
- Fecha de cierre faltante, mal formada, inexistente o de mañana: rechazada, nada guardado.
- Membresía inexistente, id inválido o ya cerrada: rechazado.
- Cerrar dos veces (doble clic): la segunda da `membership-already-closed` y no anula nada más.
- `voidChargeIds` con un cobro anterior al cierre, de otra membresía, pagado, ya anulado, repetido o que no existe: `void-charge-not-allowed` o `void-charge-ids-invalid`; nada guardado, ni el cierre.
- Anular algo sin motivo, con motivo en blanco o de más de 200 caracteres: rechazado, nada guardado.
- `becomeFormerClient: true` con otra membresía activa, o con el contacto fuera de «cliente»: `former-client-not-allowed`, nada guardado.
- La vista previa abierta antes de medianoche y confirmada después, con un posterior nuevo: `posterior-charges-changed`.
- `contacts:becomeFormerClient` con membresías activas o fuera de «cliente»: rechazado.

Servicio externo caído
- Archivo bloqueado o disco lleno: `closing-failed`, la membresía sigue activa, ningún cobro generado ni anulado, la etapa sin cambios.
- Falla simulada después de cerrar y anular un cobro, al cambiar la etapa: se deshace todo (cierre, cobros generados, anulaciones y eventos).

## Verificación

- `npm run verificar` con la salida real en el PR.
- Pruebas automáticas de cada criterio con «hoy» inyectado, incluidos cierre el mismo día de una fecha límite y el día 31.
- Verificador independiente con solo la ficha: intenta cerrar dos veces, anular un cobro de otra membresía o uno anterior al cierre, pasar a ex cliente con otra membresía activa, cerrar con fecha futura, y romper la transacción a la mitad dejando la membresía cerrada sin sus anulaciones o al revés.
- Prueba manual con Playwright por `window.api` (sin pantalla todavía).

## Entrega

- Resumen del cambio y por qué cada decisión no obvia; archivos tocados y comandos con su salida real.
- Rama `feat/cerrar-membresia`. Se acepta hasta unas 750 líneas si cerca del 60 % son pruebas, como T-19 y T-27.
- Antes del merge, Gabriel explica el cambio. Apunte al cerrar.

## Decisiones de diseño (aprobadas el 9 dic 2026, las recomendadas)

1. **Qué es «posterior al cierre» y qué se genera.** Recomendado: un cobro es **posterior si su fecha límite es posterior a la fecha de cierre**. «Generar hasta el cierre» es correr `generateCharges` con la fecha de cierre como «hoy»; como T-24 ya generó hasta hoy, casi siempre no agrega nada, pero cubre una membresía que estuvo omitida o un cierre con la app recién abierta. Los posteriores **existentes** se muestran para que el coach elija; los que se generarían después del cierre **no se crean**. Alternativa: posterior = periodo posterior al mes del cierre; dejaría como deuda un cobro que vence días después de que la persona se fue.
2. **Qué se puede anular al cerrar.** Recomendado: **solo posteriores sin pagar** (pendientes o vencidos). Un posterior pagado (pago adelantado) se trata aparte: primero se anula el pago con T-27. Así el cierre nunca toca plata cobrada. Alternativa: anular pago y cobro en un paso; mezcla dos correcciones en una.
3. **Pasar a ex cliente después.** D28 lo permite, pero la regla de etapas solo deja `cliente → ex_cliente` con el motivo `membership-closed`. Recomendado: canal **`contacts:becomeFormerClient`**, que revisa que no queden membresías activas y usa ese motivo. Alternativa: aflojar la regla de etapas para cambios manuales; dejaría pasar a ex cliente a alguien con membresía activa.
4. **Un motivo para todas las anulaciones del cierre.** Recomendado: **uno solo** (por ejemplo «Cerró la membresía el 30 nov»), que se guarda en cada evento. Alternativa: un motivo por cobro; más pasos para el mismo hecho.
5. **Cerrar una cerrada.** Recomendado: **error `membership-already-closed`**, no un éxito silencioso, porque el pedido trae anulaciones y una etapa que no se aplicarían.
6. **Dónde vive.** Recomendado: `src/main/memberships/closing.ts` para la lógica, y en `repository.ts` solo SQL (`findMembershipById`, `closeMembership`). `memberships/handlers.ts` ya tiene 230 líneas. `findMembershipById` queda disponible para T-30, que se lanza después.
7. **Vista previa con control.** Recomendado: **sí**, como la conversión de T-19: la vista previa lista los posteriores y el cierre exige la misma lista. Cubre la medianoche entre ver y confirmar.

## Riesgos

- Que el cierre quede a medias (cerrada sin anular, o anulados sin cerrar): todo en una transacción; las funciones de T-27 no abren la suya; una prueba fuerza la falla al final.
- Que se pase a ex cliente con otra membresía activa: se revisa dentro de la transacción, después de cerrar.
- Que «vencido» de un posterior confunda: el estado se calcula con «hoy», no con la fecha de cierre; la vista previa muestra los dos datos.
- Que una membresía cerrada vuelva a generar: T-24 filtra `closed_on IS NULL`; una prueba lo comprueba después de cerrar.
