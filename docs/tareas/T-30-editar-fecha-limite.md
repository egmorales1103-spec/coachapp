# Ficha de tarea — T-30: editar la fecha límite de una membresía

Estado: **aprobada (9 dic 2026), con todas las decisiones recomendadas** · CRM: CD-T-30 en `docs/plan_crm.json` · Entrega 2 · Tamaño S · Verificador independiente: **sí** · Revisión humana: **sí** (cobros y regla de negocio) · Aprobación previa: no (no hay migración)

## Objetivo

Que el coach cambie **el día del mes** en que vencen los cobros de una membresía (D4 «editable», D26). El cambio **solo afecta los periodos que todavía no tienen cobro**; los cobros ya creados no cambian, y el primer mes siempre vence el día de inicio (D5). Antes de confirmar, el coach ve qué va a pasar: cuándo vence el próximo cobro y si se crea alguno en ese momento. Regla y canales, sin pantalla (T-31).

## Depende de

- T-24 integrada y **T-29 integrada** (reutiliza `findMembershipById` y el tipo `Membership` con `closed_on`; decisión 5). D4, D5 y D26 aprobadas.
- Decisiones aprobadas por Gabriel el 9 dic 2026.
- Le sigue T-31 (pantalla de la membresía).

## Punto de entrada

- `generateCharges`, `dueDateOf` y `validateMembership` en `src/shared/rules/` (T-16): con el día nuevo, `generateCharges` ya calcula bien las fechas de los periodos sin cobro y respeta el primer mes. **No se reescribe la regla.**
- `MEMBERSHIP_DAY_MAX` en `src/shared/rules/membership.ts`.
- `findMembershipById` (de T-29) en `src/main/memberships/repository.ts`; `readLastSeenOn` de `src/main/charge-generation/repository.ts`; `insertCharge`.
- Módulo `src/main/memberships/`: archivo nuevo `day-change.ts`.
- Pruebas: `tests/membership-day-change.test.ts`.

## Alcance

Entra:
- **Función pura** `nextDueDate(terms, existingPeriods, today)` en `src/shared/rules/billing.ts`: la fecha límite del próximo periodo sin cobro. La usan la vista previa y, después, T-31 para mostrar el efecto mientras el coach elige.
- **`memberships:previewDayChange`** `{ membershipId, dayOfMonth }`, solo lectura: valida, y devuelve el día actual, el nuevo, la próxima fecha límite con el día nuevo, los cobros que se **crearían ahora** (decisión 1) y la cantidad.
- **`memberships:updateDay`** `{ membershipId, dayOfMonth, expectedChargeCount }`. En **una transacción `immediate`**:
  1. valida: id entero positivo; día entero de 1 a 31;
  2. lee la membresía; si no existe, `membership-not-found`; si está cerrada, `membership-closed` (decisión 3);
  3. si el día es el mismo, devuelve la membresía sin escribir (decisión 4);
  4. `UPDATE memberships SET day_of_month = ? WHERE id = ? AND closed_on IS NULL`, exigiendo una fila;
  5. genera **en el momento** los cobros que falten de esa membresía con el día nuevo, con el control del reloj de D20 (`last_seen_on`); si la cantidad no es la de la vista previa, `charge-count-changed` sin escribir nada;
  6. devuelve la membresía actualizada, los cobros creados y, si el reloj está atrasado, el aviso (el día se guarda igual, sin generar).
- Errores: `membership-id-invalid`, `membership-not-found`, `membership-closed`, `day-invalid`, `expected-charge-count-invalid`, `charge-count-changed`, `today-invalid`, `day-change-failed`.

No entra:
- Pantalla (T-31).
- Cambiar la fecha de inicio, el precio o el plan (D6: cambiar de plan es cerrar y abrir otra; D7: el precio se conserva).
- Cambiar la fecha límite de un cobro ya creado (D26: solo periodos sin cobro).
- Historial de cambios de día (decisión 2).
- Corregir membresías omitidas por datos incompletos: su problema es el inicio o el precio, que no se editan (respuesta a la pregunta del verificador de T-25).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Ningún nombre ni monto en logs o errores técnicos.

Caso normal
- Membresía desde el 15 de septiembre con cobros hasta diciembre (vence el 15). Hoy 8 de diciembre, día nuevo 5: los cobros existentes no cambian; enero vencerá el 5 y se generará el 29 de diciembre.
- Día nuevo 31: febrero vence el 28 (o el 29 en bisiesto), los meses de 30 días el 30.
- Día nuevo anterior al de hoy en un mes cuyo cobro todavía no existe: el cobro se crea en el momento, ya con su fecha nueva, aunque quede vencido; la vista previa lo muestra antes (decisión 1).
- Día nuevo que mete el próximo periodo dentro de los 7 días: el cobro se crea en el momento, no al día siguiente (decisión 1).
- Membresía con inicio futuro: el primer mes sigue venciendo el día de inicio; el día nuevo rige desde el segundo.
- Un día editado anterior al inicio no agrega cobro en el mes de inicio (D26, nota de T-16).
- Después del cambio, la generación al abrir (T-24) y el vigilante (T-25) usan el día nuevo y no duplican nada.
- `memberships:listForContact` muestra el día nuevo.

Dato inválido o faltante
- Día faltante, 0, 32, decimal, texto o negativo: `day-invalid`, nada guardado.
- Membresía inexistente, id inválido o cerrada: rechazado.
- Mismo día que el actual: éxito sin escribir y sin crear cobros.
- `expectedChargeCount` faltante o distinto de lo que se crearía (por ejemplo, vista previa antes de medianoche): rechazado sin guardar el día.
- Reloj atrasado: el día se guarda, no se crea ningún cobro y la respuesta trae el aviso de D20.
- Doble clic: la segunda llamada ve el mismo día y no hace nada.

Servicio externo caído
- Archivo bloqueado o disco lleno: `day-change-failed`, el día y los cobros siguen como estaban.
- Falla simulada después del `UPDATE`, al insertar un cobro: se deshace también el cambio de día.

## Verificación

- `npm run verificar` con la salida real en el PR.
- Pruebas automáticas de cada criterio con «hoy» inyectado, con una tabla de días (1, 15, 28, 29, 30, 31) contra meses de 28, 29, 30 y 31 días.
- Verificador independiente con solo la ficha: intenta cambiar la fecha de un cobro ya creado, duplicar un periodo cambiando el día dos veces, editar una cerrada, y que la vista previa y el cambio no coincidan.
- Prueba manual con Playwright por `window.api`.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia; archivos tocados y comandos con su salida real.
- Rama `feat/editar-fecha-limite`, PR de menos de 400 líneas sin contar pruebas.
- Antes del merge, Gabriel explica el cambio. Apunte si hubo conceptos nuevos.

## Decisiones de diseño (aprobadas el 9 dic 2026, las recomendadas)

1. **Generar en el momento.** Recomendado: **sí, dentro de la misma transacción**. El vigilante de T-25 ya dio el día por resuelto, así que sin esto un cobro que entra en la ventana de 7 días esperaría hasta el día siguiente. Incluye el caso en que el cobro de este mes todavía no existe y su fecha nueva ya pasó: se crea vencido, que es lo que dice D26 al pie de la letra, y la vista previa lo avisa. Alternativa: que el cambio rija desde el mes siguiente si la fecha nueva de este mes ya pasó; es más amable, pero cambia D26 y necesita guardar por qué mes empezó a regir.
2. **Historial del cambio de día.** Recomendado: **no guardarlo**. D11 («nada se borra») habla de pagos y cobros, y los cobros ya creados no cambian. Guardarlo pediría una migración. Alternativa: tabla `membership_day_changes`, con migración y aprobación previa.
3. **Membresía cerrada.** Recomendado: **rechazar** (`membership-closed`). Una cerrada no genera más cobros, así que su día no tiene efecto, y D28 dice que no se reabre.
4. **Mismo día.** Recomendado: **éxito sin escribir**, para que repetir no haga nada (idempotencia). Alternativa: error `day-unchanged`, como `stage-unchanged` de T-13; obliga a la pantalla a tratarlo como error.
5. **Después de T-29, no en paralelo.** Las dos tocan `src/main/memberships/` y necesitan `findMembershipById`; lanzarlas juntas repetiría el conflicto de `readToday` de T-24 y T-26. Recomendado: **T-30 empieza cuando T-29 esté integrada**. Es S, así que el costo es poco.
6. **Vista previa con control.** Recomendado: **sí**, como T-19 y T-29: el coach ve cuántos cobros se crean en el momento, y el cambio exige la misma cantidad.

## Riesgos

- Que un cobro ya creado cambie de fecha: el `UPDATE` solo toca `memberships`; la generación recibe todos los periodos existentes, incluidos pagados y anulados.
- Que el primer mes deje de vencer el día de inicio: lo garantiza `generateCharges` (T-16); una prueba lo fija con inicio futuro.
- Que el cambio de día y los cobros creados queden desparejos: misma transacción, con prueba de falla al insertar.
- Que el día 31 rompa febrero: `dueDateOf` usa el último día del mes; la tabla de pruebas lo cubre.
