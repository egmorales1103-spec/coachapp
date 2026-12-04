# Ficha de tarea — T-19: convertir a cliente

Estado: **aprobada (4 dic 2026): decisiones 1 a 9 como se propusieron; decisiones 10 a 12 tras la verificación, el mismo día** · CRM: CD-T-19 en `docs/plan_crm.json` · Entrega 1 · Tamaño M (una sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (cobros, regla de negocio y dinero)

## Objetivo

Que el coach convierta un lead (lead, contactado o negociando) en cliente con **una sola acción**: elige un plan activo y una fecha de inicio, ve antes cuántos cobros se van a crear, y la app guarda **juntas o ninguna** la membresía, sus cobros y el cambio de etapa (D8, flujo «Convertir a cliente»). Si la persona ya tiene una membresía igual (mismo plan, D25), no crea otra y avisa. Solo reglas y canales; la pantalla es T-20.

## Depende de

- T-13 integrada: `canChangeStage(from, 'cliente', 'conversion')` y el historial de etapas.
- T-16 integrada: `validateMembership`, `generateCharges`, `previewChargeCount`.
- T-17 integrada: tablas `memberships` y `charges` con `UNIQUE (membership_id, period)`.
- T-18 integrada: planes activos y desactivados.
- D7, D8, D21, D24, D25, D26 aprobadas.
- Le siguen T-20 (pantalla de conversión), T-21 (conjunto ficticio) y T-24 (generar al abrir).

## Punto de entrada

- Consultas en `src/main/memberships/repository.ts` y manejadores en `src/main/memberships/handlers.ts`, con el estilo de `src/main/plans/` y `src/main/contacts/`.
- Tipos `Membership` (fila guardada) y `Charge` en `src/shared/membership.ts`, como `src/shared/plan.ts`.
- Canales en `src/shared/ipc.ts` → `src/main/index.ts` → `src/preload/index.ts`.
- Reutiliza `insertStageChange` y `updateContactStage` de `src/main/contacts/repository.ts`, y `localToday` de `src/main/clock.ts`.
- Pruebas: `tests/memberships-handlers.test.ts`.

## Alcance

Entra:
- `memberships:previewConversion` — recibe `contactId`, `planId` y `startOn`; valida lo mismo que la conversión y devuelve, sin escribir nada, el precio que se copiará y la lista de cobros que se crearían (periodo, fecha límite, monto), con su cantidad (D25).
- `memberships:convert` — recibe lo mismo más `expectedChargeCount` (decisión 5). En **una transacción**: crea la membresía (precio y moneda copiados del plan, D7; día = día de inicio, decisión 4; `created_on` = hoy), crea los cobros que da `generateCharges` (decisión 2), pasa el contacto a «cliente» y anota el cambio en el historial con fecha de hoy. Devuelve el contacto, la membresía y los cobros.
- Validaciones: contacto existente en lead, contactado o negociando (`canChangeStage` con motivo `conversion`); plan existente y **activo**; fecha de inicio válida (`parseIsoDate`, pasada o futura, D25).
- «Membresía igual» (decisión 3): si ya hay una membresía del mismo contacto y el mismo plan, `duplicate-membership` y no se guarda nada.

No entra:
- Pantalla de conversión (T-20).
- Agregar una segunda membresía a quien ya es cliente (decisión 6).
- Generar cobros al abrir la app o al cambiar el día (T-24, T-25), y el aviso de reloj retrocedido (D20, decisión 7).
- Editar el día de la membresía (T-30), cerrar membresías (T-29), pagos y anulaciones (T-23 en adelante).
- Descuentos o un precio distinto al del plan (D24).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen.

Caso normal (hoy = 2026-12-04 con reloj fijo en las pruebas)
- Convertir un lead con «Mensual» (2 500 000 céntimos CRC) e inicio 2026-12-04: queda «cliente»; una membresía con `start_on` 2026-12-04, `day_of_month` 4 y precio 2 500 000 CRC; **un** cobro 2026-12 que vence el 2026-12-04; una fila en el historial `lead → cliente` con fecha de hoy. Lo mismo desde contactado y desde negociando.
- Inicio pasado 2026-09-15: se crean 3 cobros (2026-09, 2026-10 y 2026-11, que vencen el 15 de cada mes); el de 2026-12 vence el 15-dic y se genera desde el 8, así que todavía no. La vista previa decía 3.
- Inicio futuro 2026-12-20: se genera desde el 13-dic, así que **0 cobros**; la vista previa dice 0 y la membresía se crea igual. Inicio 2026-12-10: se genera desde el 3-dic, **1 cobro**.
- Día 31: inicio 2026-10-31 crea 2 cobros: 2026-10 (vence 31-oct) y 2026-11 (vence 30-nov). El de 2026-12 vence el 31-dic y se genera desde el 24, así que todavía no.
- Cambiar después el precio del plan no cambia la membresía ni sus cobros (D7).
- La vista previa no escribe nada: contar filas antes y después.

Dato inválido o faltante
- Sin plan, sin fecha de inicio, `planId`/`contactId` que no son enteros positivos, fecha con formato malo o que no existe (2026-02-30) o fuera de 2000–2100: error claro, nada se guarda (flujo: «sin plan o sin fecha de inicio no continúa»).
- Plan que no existe o **desactivado**: error, nada se guarda.
- Contacto que no existe: «contacto no encontrado».
- Contacto en «cliente», «ex cliente» o «perdido»: el error de `canChangeStage` (`stage-unchanged` o el que corresponda), nada se guarda.
- `expectedChargeCount` que no coincide con lo que se generaría ahora: `charge-count-changed` con la cantidad nueva, nada se guarda.
- Ya hay una membresía del mismo contacto y plan: `duplicate-membership`, nada se guarda.

Servicio externo caído
- Base de solo lectura o disco lleno: `ok: false` con mensaje claro; el contacto sigue en su etapa, sin membresía, sin cobros y sin fila de historial.
- **Falla a mitad de la transacción** (provocada en la prueba, por ejemplo un cobro que choca con `UNIQUE` o un `CHECK`): no queda ni la membresía ni ningún cobro ni el cambio de etapa.
- Se repite: convertir dos veces seguidas (doble clic) crea una sola membresía; la segunda llamada devuelve error de etapa y no cambia nada.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio, con una tabla de fechas de inicio (hoy, pasada, futura dentro y fuera de los 7 días, día 29/30/31, febrero) y la cantidad de cobros esperada, calculada a mano en la ficha de la prueba.
- Verificador independiente: recibe solo la ficha. Intenta dejar datos a medias (falla a mitad), crear dos membresías iguales, convertir con un plan desactivado o un contacto perdido, colar un precio distinto al del plan, fechas raras y contar cobros mal.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas sin contar pruebas, rama `feat/convertir-cliente`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte con los conceptos nuevos (transacción que abarca varias tablas, vista previa que no escribe, cantidad esperada como control).

## Decisiones de diseño (aprobadas por Gabriel el 4 dic 2026, tal como se recomendaron)

1. **Dónde vive el canal.** Recomendado: módulo nuevo `src/main/memberships/`, con `memberships:convert` y `memberships:previewConversion`. La conversión cambia la etapa, pero su dato principal es la membresía; T-29 (cerrar) y T-30 (editar día) caerán en el mismo módulo.
2. **«Primer cobro» o todos los que tocan.** El plan dice «membresía, primer cobro y etapa», pero D25 acepta inicio pasado y pide mostrar «cuántos cobros se crearán». Recomendado: **crear todos los que da `generateCharges` hasta hoy** (pueden ser 0, 1 o varios), los mismos que cuenta `previewChargeCount`. Así lo que ve el coach es lo que se guarda, y T-24 no tiene que completar nada al abrir. Alternativa: crear solo el primero y dejar el resto a T-24, pero entonces la vista previa mentiría hasta que exista T-24.
3. **Qué es «membresía igual».** Todavía no hay cierre (`closed_on` llega en T-23). Recomendado: **cualquier** membresía del mismo contacto y plan cuenta como igual, y es un **error** (`duplicate-membership`), no un aviso con confirmación, porque el flujo dice «no crea otra». Cuando T-23 agregue `closed_on`, la revisión pasa a «igual y activa» y el índice único parcial la respalda en la base. Nota: con las reglas de etapa actuales este caso casi no se alcanza (quien tiene membresía es cliente y no se convierte), pero se revisa igual dentro de la transacción.
4. **Día de la membresía.** Recomendado: **el día de la fecha de inicio**, sin elegirlo al convertir. D26 dice que el día se edita después (T-30). Menos campos en la pantalla y una regla menos que probar.
5. **Control de la cantidad vista.** Recomendado: `memberships:convert` recibe `expectedChargeCount` y rechaza si no coincide con lo que se generaría en ese momento (`charge-count-changed`). Cubre el caso de abrir la vista previa antes de medianoche y confirmar después, o de cambiar la fecha sin volver a pedir la vista previa. Cuesta un parámetro.
6. **Segunda membresía de un cliente** (otro plan). El flujo «No crea otra membresía activa igual» insinúa que un cliente puede tener varias, pero ninguna tarea del plan lo pide. Recomendado: **fuera de T-19**; si se quiere, se agrega una tarea nueva al plan (por ejemplo T-60) después de T-20.
7. **Reloj retrocedido (D20).** La última fecha de apertura llega en T-23. Recomendado: T-19 llama a `generateCharges` con `lastSeenOn = null` y no avisa; T-24 conecta el control. Es un hueco conocido hasta T-23, solo con datos ficticios.
8. **Fecha de inicio muy lejana.** D25 acepta pasada o futura, y `parseIsoDate` ya limita a 2000–2100. Recomendado: **ningún tope de negocio** más; la vista previa muestra la cantidad (por ejemplo, 80 cobros) y el coach decide. Alternativa: frenar inicios de más de 12 meses atrás.
9. **Tamaño del PR.** Como en T-11 y T-18, se acepta un PR de hasta unas 750 líneas si cerca del 60 % son pruebas.
10. **Tamaño real (aprobado el 4 dic 2026).** El PR quedó en unas 1044 líneas: unas 300 de código y unas 640 de pruebas. Se acepta así, porque la tabla de fechas de inicio cubre febrero, bisiestos y los días 29, 30 y 31.
11. **Cantidad nueva en `charge-count-changed` (hallazgo del verificador, aprobado el 4 dic 2026).** Va solo dentro del mensaje («ahora se crearían N»), no como campo aparte. T-20 vuelve a pedir la vista previa, que de todos modos necesita para mostrar los cobros nuevos.
12. **Causa de las fallas inesperadas (hallazgo del verificador, aprobado el 4 dic 2026).** `conversion-failed` y `conversion-preview-failed` muestran un mensaje claro pero no guardan la causa técnica, igual que contactos y planes. Se resuelve en una tarea aparte (T-60), para todos los módulos a la vez y sin datos personales; se agrega al plan al cerrar T-19.

## Riesgos

- Que la vista previa y la conversión calculen distinto: las dos llaman a la misma función con el mismo «hoy», y la decisión 5 lo comprueba en cada conversión.
- Que una falla deje datos a medias: todo va dentro de `db.transaction`; la prueba fuerza una falla después de crear la membresía.
- Que el monto se tome de la entrada y no del plan: el canal no recibe monto; lo lee del plan dentro de la transacción.
- Muchos cobros de una vez con un inicio lejano: son pocas filas (12 por año) y van en la misma transacción.
