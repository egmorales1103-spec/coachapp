# Apuntes — T-29: cerrar una membresía y preguntar si pasa a ex cliente

Fecha: 2026-12-09 · PR #63 (integrado el 9 dic 2026) · ficha en [docs/tareas/T-29-cerrar-membresia.md](../tareas/T-29-cerrar-membresia.md)

Aquí solo va lo nuevo. Las funciones de anulación que se componen dentro de otra transacción, `VoidReason` y la máquina de estados del cobro, en [T-27](2026-12-08-T-27-anular-pagos-y-cobros.md). La vista previa con cantidad esperada (`charge-count-changed`), en la conversión de T-19. La generación de cobros y su ventana de 7 días, en [T-24](2026-12-08-T-24-generar-cobros-al-abrir.md). `closed_on` y el índice parcial, en [T-23](2026-12-07-T-23-migracion-4-pagos-anulaciones-cierre.md).

## 1. Qué se construyó

- El coach ya puede cerrar una membresía con la fecha de hoy o una anterior. La deuda anterior al cierre se conserva y los cobros posteriores se pueden anular de a uno, con un motivo común.
- Antes de cerrar hay una vista previa que muestra qué cobros quedan después del cierre, cuánto se debe y si hay que preguntar si la persona pasa a ex cliente. El cierre exige que lo que se confirma sea lo que se vio.
- Si no pasó a ex cliente al cerrar, puede pasar después con otro canal. Todavía no hay pantalla: llega con T-31.

## 2. El flujo: el coach cierra la membresía de una persona de prueba

La membresía empezó el 15 de septiembre, hoy es 8 de diciembre y hay cobros de septiembre a diciembre (el de diciembre vence el 15). Septiembre a noviembre siguen sin pagar.

1. La pantalla (T-31) llama a `window.api.previewClose({ membershipId: 1, closedOn: '2026-12-08' })`.
2. `previewCloseHandler` lee «hoy», valida la fecha con `validateClosingDate` (obligatoria, real y no posterior a hoy) y llama a `planClosing`.
3. `planClosing` busca la membresía (si no existe, `membership-not-found`; si ya tiene `closed_on`, `membership-already-closed`), arma los cobros que faltarían hasta el cierre con `generateCharges` y separa los **posteriores**: los que ya existen con fecha límite mayor que la de cierre.
4. La vista previa responde: diciembre es posterior, la deuda es de 3 cobros, y `asksFormerClient` es verdadero porque la persona está en «cliente» y no tiene otra membresía activa. No se escribió nada.
5. El coach elige anular diciembre, escribe «Cerró el 8 dic» y dice que sí pasa a ex cliente. La pantalla llama a `memberships:close` con `voidChargeIds: [4]`, el motivo, `becomeFormerClient: true` y `expectedPosteriorChargeIds: [4]` (la lista que mostró la vista previa).
6. `readCloseRequest` valida todo **antes** de abrir la transacción: ids enteros positivos y sin repetir, `becomeFormerClient` booleano, y el motivo con `validateVoidReason` solo si se anula algo.
7. Se abre una transacción `immediate` y se vuelve a calcular el plan, porque entre la vista previa y la confirmación pudo pasar algo.
8. Antes de escribir se hacen todas las comprobaciones: los posteriores de ahora son iguales a los esperados (si no, `posterior-charges-changed`); cada cobro a anular es posterior, de esta membresía, y no está pagado ni anulado (si no, `void-charge-not-allowed`); y, si pide ex cliente, `checkFormerClientAllowed` (si no, `former-client-not-allowed`).
9. Recién entonces se escribe, en este orden: se insertan los cobros omitidos, `closeMembership` hace el `UPDATE ... WHERE closed_on IS NULL` y exige una fila, `voidCharge` anula cada cobro elegido, y se cambia la etapa a `ex_cliente` con su fila de historial. Cualquier fallo en este tramo lanza un error.
10. La transacción se confirma y el canal devuelve la membresía cerrada, los cobros generados, los anulados y el contacto. Si algo lanzó, `closing-failed` y no queda nada.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/main/memberships/closing.ts` (nuevo) | Vista previa, cierre y `checkFormerClientAllowed`: toda la lógica del cierre |
| `src/main/memberships/repository.ts` | `findMembershipById`, `closeMembership` (reutilizable por T-30), `listChargesOfMembership`, `countActiveMembershipsOfContact`; `closed_on` en las columnas |
| `src/shared/rules/membership.ts` | `validateClosingDate` |
| `src/shared/membership.ts` | `closed_on` en `Membership` y los tipos `ClosingPreview`, `ClosingDebt`, `MembershipClosing` |
| `src/main/contacts/handlers.ts` | `becomeFormerClientHandler`: pasar a ex cliente después del cierre |
| `src/shared/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts` | Canales `memberships:previewClose`, `memberships:close` y `contacts:becomeFormerClient` |
| `tests/membership-closing.test.ts` (nuevo) | 63 pruebas: reglas, vista previa, cierre, datos inválidos y fallas de disco |
| `tests/memberships-*.test.ts` (tres archivos) | Una línea `closed_on: null` por el cambio del tipo `Membership` |

## 4. Conceptos nuevos

**En better-sqlite3, solo lanzar un error deshace la transacción.** `db.transaction(función)` confirma si la función termina y deshace si **lanza**. Devolver un `Result` con `ok: false` es, para la base, terminar bien: confirma todo lo escrito hasta ahí. En el resto de la app esto no molestaba porque las comprobaciones iban antes de cualquier escritura. En el cierre la ficha original ponía algunas comprobaciones **después** de escribir, y devolver un rechazo ahí habría dejado la membresía cerrada a medias. Por eso hay dos zonas: antes de escribir se **devuelve** el rechazo (no hay nada que deshacer); después de escribir, cualquier problema se **lanza** (hay que deshacer todo).

**Comprobar antes de escribir.** Es ordenar el trabajo de modo que todo lo que puede decir «no» ocurra primero, y todo lo que escribe ocurra al final. Así los rechazos esperados (datos inválidos) no dependen de que la base sepa deshacer, y los errores inesperados (disco lleno) sí, y quedan separados.

**Vista previa con control.** La vista previa devuelve la lista de ids de cobros posteriores. Al cerrar, el cliente manda esa misma lista (`expectedPosteriorChargeIds`) y el servidor recalcula y compara. Si no coinciden, rechaza sin escribir. Es la misma idea que `expectedChargeCount` de T-19, pero con ids en vez de una cantidad: contar no alcanza cuando lo que importa es **cuáles** cobros se van a poder anular.

**Dos «fechas de hoy» que no son la misma.** Hay tres fechas en juego: «hoy» (la del reloj), la **fecha de cierre** (hoy o anterior) y la **fecha límite** de cada cobro. Un cobro es *posterior* si su fecha límite es mayor que la de cierre. Pero *vencido* se calcula con «hoy», no con el cierre. Un cobro de diciembre puede ser a la vez «posterior» (cerré el 30 de noviembre) y «vencido» (hoy ya es 20 de diciembre). La vista previa muestra los dos datos y no hay que confundirlos. Además, los cobros generados y las anulaciones llevan la fecha de **hoy**, porque son hechos de la app que ocurren hoy, no hechos de la membresía.

**Cerrar el mismo día de una fecha límite.** La comparación es estricta: un cobro que vence el 15 y se cierra el 15 **no** es posterior, se debe. Con el día 31 pasa lo mismo con el clamp: en noviembre vence el 30, así que cerrar el 30 lo deja como deuda y cerrar el 29 lo deja como posterior.

**La deuda de la vista previa y la de la lista no son la misma cuenta.** `debt` de la vista previa suma los cobros sin pagar ni anular con fecha límite hasta el cierre, **más** los que se generarían al cerrar. Los posteriores quedan fuera: se anulan o se quedan, pero se muestran aparte. En cambio, `memberships:listForContact` muestra todos los cobros de la membresía con su estado a «hoy»: si el coach no anuló diciembre, ahí aparece como pendiente o vencido y sigue siendo deuda (D9). El total de la vista previa es, entonces, lo que se debe *por haber usado la membresía hasta el cierre*; lo de la lista es lo que hay que cobrar de verdad.

## 5. Por qué se hizo así y no de otra forma

- **No se generan cobros que vencen después del cierre.** Se filtran los que tendrían `dueDate > closedOn`. Si se crearan, nacerían ya como posteriores pero sin id en la vista previa, y el coach no podría elegir anularlos. Sin filtrar, el coach cerraría y se encontraría con un cobro nuevo que nunca vio.
- **Anular solo posteriores sin pagar (decisión 2).** Un posterior pagado (pago adelantado) se corrige antes con T-27. El cierre nunca toca plata cobrada.
- **Un motivo para todas las anulaciones (decisión 4).** Es un solo hecho («cerró la membresía»); pedir un motivo por cobro era más pasos para lo mismo.
- **Cerrar una cerrada es un error (decisión 5).** Un éxito silencioso ocultaría que las anulaciones y el cambio de etapa del segundo pedido no se aplicaron.
- **`contacts:becomeFormerClient` aparte (decisión 3).** La regla de etapas solo deja `cliente → ex_cliente` con el motivo `membership-closed`. En vez de aflojarla para cambios manuales, un canal propio revisa que no queden membresías activas y comparte `checkFormerClientAllowed` con el cierre.
- **`validateClosingDate` sin el inicio.** La ficha traía `startOn` pero la regla no compara contra él (cerrar antes de empezar es cancelar), así que el parámetro sobraba y el lint lo rechazaría.
- **Tamaño pasado de lo acordado.** Unas 1080 líneas contra ~750; ~58 % son pruebas. Se aceptó porque no se encontró un corte que no dejara el cierre a medias.

## 6. Qué podría romperse

- **Que alguien «ordene» el cierre moviendo una comprobación después del primer `INSERT` o `UPDATE`** y devuelva un rechazo en vez de lanzar: la membresía quedaría cerrada sin sus anulaciones. Las pruebas comparan una foto de las tablas antes y después en cada rechazo, pero solo en los casos escritos.
- **Que T-30 reutilice `closeMembership` fuera de una transacción** o sin hacer sus propias comprobaciones previas: la función solo cambia una fila, no revisa posteriores ni etapa.
- **El historial de etapas no guarda el motivo.** La ficha decía que `membership-closed` quedaba «en el historial», pero `contact_stage_changes` solo guarda de qué etapa a cuál y la fecha. El motivo existe en la regla (`canChangeStage`), no en la tabla. Cualquier pantalla que quiera mostrar «pasó a ex cliente por cierre» tendría que deducirlo o agregar una columna con migración.
- **`becomeFormerClientHandler` no valida «hoy».** Usa `today()` directo para la fecha del historial, sin `readToday`. Si el reloj devolviera algo que no es una fecha, se guardaría tal cual. Los demás canales de esta tarea sí lo validan; este quedó distinto.
- **Dos códigos de error que la ficha no listaba** (`expected-posterior-invalid` y `become-former-client-invalid`): la pantalla de T-31 tiene que traducirlos o el coach verá un error sin explicación.
- **Un cobro generado en el cierre que luego se anula a mano** no es un caso probado.

### Lo que NO se verificó

- **La prueba manual por `window.api` con Electron real.** Las 63 pruebas llaman a los handlers directamente con una base en memoria; no se pasó por el puente de preload ni por IPC. Un canal mal conectado en `index.ts` o `preload/index.ts` solo lo detectaría el tipado (que pasó) o esa prueba manual.
- Las fallas de disco se **simulan** haciendo que `prepare` lance `SQLITE_FULL` o `SQLITE_BUSY`; no se llenó un disco ni se bloqueó un archivo de verdad.
- El caso de dos ventanas o dos clics reales a la vez: se prueba cerrar dos veces seguidas, no en paralelo.

## 7. Tres preguntas de autoevaluación

1. Un cierre pide anular un cobro que resulta estar pagado. ¿En qué momento se detecta, qué devuelve y qué queda guardado? ¿Habría cambiado algo si el chequeo estuviera después de cerrar la membresía?
2. La membresía vence el día 31. El coach la cierra el 30 de noviembre. ¿El cobro de noviembre es posterior? ¿Y si la cierra el 29?
3. Cerraste el 30 de noviembre un 20 de diciembre y no anulaste el cobro de diciembre. ¿Ese cobro es posterior, es vencido, y cuenta en `debt` de la vista previa?

### Respuestas

1. Se detecta **antes de escribir**, en las comprobaciones previas (`checkVoidTargets`): devuelve `void-charge-not-allowed` y no queda nada guardado. Si el chequeo estuviera después de cerrar y devolviera el rechazo, la base lo tomaría como una transacción terminada con éxito y confirmaría el cierre; para evitarlo habría que lanzar un error.
2. En noviembre el cobro vence el 30 (el día 31 se ajusta al último del mes). Cerrando el 30 **no** es posterior (la fecha límite no es mayor que la de cierre) y queda como deuda. Cerrando el 29 **sí** es posterior.
3. Es **posterior** (vence el 15 de diciembre, después del 30 de nov) y es **vencido** (hoy es 20 de diciembre, pasó su fecha límite). **No** cuenta en `debt` de la vista previa, que solo suma cobros con fecha límite hasta el cierre. Sí sigue apareciendo como vencido en `memberships:listForContact`, así que la deuda existe aunque la vista previa no la sume.
