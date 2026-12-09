# Apuntes — T-30: editar la fecha límite de una membresía

Fecha: 2026-12-09 · PR #65 (integrado) · ficha en [docs/tareas/T-30-editar-fecha-limite.md](../tareas/T-30-editar-fecha-limite.md)

Aquí solo va lo nuevo. La vista previa con control (`expectedChargeCount`) y que una transacción solo se deshace si se lanza un error, en [T-19](2026-12-04-T-19-convertir-a-cliente.md). El reloj atrasado (D20) y la generación, en [T-24](2026-12-08-T-24-generar-cobros-al-abrir.md) y [T-25](2026-12-08-T-25-generar-al-cambiar-el-dia.md). El día 31 y febrero (`dueDateOf`), en [T-16](2026-11-26-T-16-reglas-dinero-calendario.md).

## 1. Qué se construyó

El coach puede cambiar el día del mes en que vencen los cobros de una membresía. Antes de confirmar ve cuándo vence el próximo cobro y si se crea alguno en ese momento. Los cobros que ya existen no cambian nunca; el día nuevo solo vale para los periodos que todavía no tienen cobro.

## 2. El flujo: el coach cambia el día 15 por el 5 (hoy es 8 de diciembre)

1. La vista previa lee la membresía, sus cobros y `last_seen_on`, y calcula con el día nuevo qué cobros faltan y cuál es la próxima fecha límite. No escribe nada.
2. Al confirmar, el proceso principal abre una transacción `immediate` y repite el mismo cálculo (el plan).
3. Si la membresía está cerrada o la cantidad de cobros a crear ya no es la de la vista previa, devuelve un error sin haber escrito nada.
4. Si el día es el mismo que el guardado, devuelve la membresía tal cual y no escribe.
5. Recién entonces hace el `UPDATE` del día y crea los cobros que el día nuevo deja dentro de la ventana de 7 días. Si algo falla aquí, se lanza un error y se deshace todo, también el día.

## 3. Archivos tocados y qué hace cada uno

- `src/main/memberships/day-change.ts`: las dos operaciones (vista previa y cambio) y el plan que comparten.
- `src/shared/rules/billing.ts`: `nextDueDate`, función pura.
- `src/main/memberships/repository.ts`: `updateMembershipDay`, que solo toca `memberships`.
- `src/shared/membership.ts`, `ipc.ts`, `preload/index.ts`, `main/index.ts`: tipos y los dos canales.
- `src/main/charge-generation/generate.ts`: se exportó `parseLastSeenOn` para reutilizarla.
- `tests/membership-day-change.test.ts`: la tabla de días y los casos de la ficha.

## 4. Conceptos nuevos

- **Un solo plan para la vista previa y la confirmación.** La función que calcula qué pasaría (`planDayChange`) la usan las dos operaciones. Así no pueden contar cosas distintas; si entre una y otra cambia algo (por ejemplo, pasó la medianoche), `expectedChargeCount` lo detecta.
- **Un cambio de configuración que solo mira hacia adelante.** No reescribe el pasado: el `UPDATE` toca solo la membresía, y la regla de generación ya trata como «existentes» a los cobros pagados, anulados o pendientes, así que no se pueden duplicar ni mover.
- **`nextDueDate` sobre periodos existentes más los que se crean ahora.** Si el cambio crea el cobro de diciembre, «el próximo» que se le muestra al coach es enero, no diciembre. Por eso la vista previa le pasa a la función la unión de ambos.
- **Idempotencia por «no hacer nada».** Pedir el mismo día dos veces (doble clic) no es un error: la segunda vez el plan ve que no hay diferencia y no escribe.
- **La tabla de días como prueba.** Se prueban los días 1, 15, 28, 29, 30 y 31 contra meses de 28, 29, 30 y 31 días, para fijar que el día 31 cae en el último día del mes.

## 5. Por qué se hizo así y no de otra forma

- Se generan los cobros en el momento, dentro de la misma transacción: si no, un cobro que entra en la ventana de 7 días esperaría hasta el día siguiente (el vigilante de T-25 ya dio el día por resuelto).
- No se guarda historial de cambios de día: habría exigido una migración y los cobros ya conservan sus fechas.
- Una membresía cerrada se rechaza: no genera más cobros, así que el día no tendría efecto.

## 6. Qué podría romperse

- No se hizo la prueba manual por el IPC real (`window.api`); solo se probaron los manejadores directamente.
- Con el reloj atrasado y el mismo día, la respuesta devuelve `warning: null` (no se calcula la generación). No hay prueba de esa combinación.
- `nextDueDate` empieza a buscar en el mes de hoy. Si hubiera un periodo sin cobro anterior a este mes que no se generó (reloj atrasado), la función lo ignora y no hay prueba de ese hueco.
- Si alguien cambia `generateCharges`, la vista previa y el cambio cambian juntos; la tabla de días es la red de seguridad.

## 7. Tres preguntas de autoevaluación

1. ¿Por qué la vista previa y la confirmación usan la misma función de plan?
2. Si el coach hace doble clic en «Guardar», ¿qué pasa en la segunda llamada y por qué no es un error?
3. El día nuevo es 5 y hoy es 8 de diciembre; el cobro de diciembre no existe. ¿Qué se crea y qué fecha de «próximo cobro» ve el coach?

### Respuestas

1. Para que no puedan calcular cosas distintas; si el estado cambia entre ambas, `expectedChargeCount` lo detecta y se rechaza sin guardar.
2. El plan ve que el día guardado ya es el pedido, devuelve la membresía sin escribir y sin crear cobros: repetir no cambia nada.
3. Se crea en el momento el cobro de diciembre con vencimiento 5 de diciembre (ya vencido), y el próximo cobro que ve es el 5 de enero.
