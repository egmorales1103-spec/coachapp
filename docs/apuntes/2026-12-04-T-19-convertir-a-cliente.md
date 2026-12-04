# Apuntes — T-19: convertir a cliente

Fecha: 2026-12-04 · PR #42 · ficha en [docs/tareas/T-19-convertir-a-cliente.md](../tareas/T-19-convertir-a-cliente.md)

Aquí solo va lo nuevo. Cómo viaja un canal y `Result` están en [T-08](2026-12-01-t08-canales-contactos.md) y [T-11](2026-12-02-T-11-reglas-canales-contacto.md). `canChangeStage` y el historial de etapas, en [T-13](2026-12-02-T-13-etapas-canal-historial.md). `generateCharges` y la ventana de 7 días, en [T-16](2026-11-26-T-16-reglas-dinero-calendario.md). Las tablas de membresías y cobros, en [T-17](2026-12-04-T-17-migracion-3-planes-membresias-cobros.md). La transacción `.immediate()` y la idempotencia, en [T-18](2026-12-04-T-18-reglas-canales-planes.md).

## 1. Qué se construyó

- El coach ya puede convertir a un lead en cliente: elige un plan activo y una fecha de inicio, y la app crea la membresía, los cobros que ya tocan y el cambio de etapa, todo junto o nada.
- Antes de confirmar puede pedir una vista previa que dice cuántos cobros se van a crear, sin guardar nada.
- Si lo que vio en la vista previa ya no es cierto cuando confirma (por ejemplo, pasó la medianoche), la app no guarda y le pide mirar de nuevo. Todavía no hay pantalla: llega en T-20.

## 2. El flujo: el coach convierte a Ana con «Mensual» desde el 15 de septiembre (hoy es 4 de diciembre)

1. La pantalla (T-20) llama a `window.api.previewConversion({ contactId, planId, startOn: '2026-09-15' })`.
2. `previewConversionHandler` valida la entrada (`validateConversionRequest`: ids enteros positivos y fecha válida; si faltan plan y fecha, devuelve los dos errores juntos) y lee «hoy».
3. Llama a `planConversion`, que **solo lee**: busca el contacto y revisa con `canChangeStage` que pueda pasar a cliente; busca el plan y revisa que esté activo; revisa que no haya una membresía del mismo contacto y plan; arma los términos con el precio **del plan** y el día de la fecha de inicio; y calcula los cobros con `generateCharges`.
4. Devuelve el precio y la lista: 3 cobros (septiembre, octubre y noviembre, que vencen el 15). El de diciembre vence el 15 y se genera desde el 8, así que todavía no.
5. El coach confirma. La pantalla llama a `window.api.convertToClient({ ...lo mismo, expectedChargeCount: 3 })`.
6. `convertToClientHandler` valida la entrada y `expectedChargeCount`, y abre una transacción `.immediate()`.
7. Dentro, **vuelve a correr `planConversion`** con el mismo «hoy». Si ahora da otra cantidad, devuelve `charge-count-changed` («ahora se crearían N») sin haber escrito nada.
8. Si todo coincide, escribe: `insertMembership`, un `insertCharge` por cobro, `updateContactStage` a «cliente» e `insertStageChange` en el historial.
9. Si cualquiera de esas escrituras falla (disco lleno, archivo bloqueado, una restricción de la base), se lanza una excepción, la transacción deshace todo y el `catch` devuelve `conversion-failed`. No queda ni la membresía ni ningún cobro ni el cambio de etapa.
10. Si el coach hace doble clic, la segunda llamada encuentra a Ana ya en «cliente» y `canChangeStage` responde `stage-unchanged`.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/main/memberships/handlers.ts` | Los dos manejadores, la validación de la entrada y `planConversion`, que comparten la vista previa y la conversión |
| `src/main/memberships/repository.ts` | Consultas parametrizadas: insertar membresía, insertar cobro y «¿ya tiene una membresía con este plan?» |
| `src/shared/membership.ts` | Tipos de lo guardado (`Membership`, `Charge`) y de las respuestas (`ConversionPreview`, `Conversion`) |
| `src/shared/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts` | Registran `memberships:previewConversion` y `memberships:convert` |
| `tests/memberships-handlers.test.ts` | 75 casos: tabla de fechas de inicio, entradas malas, reglas y fallas a mitad |
| `docs/tareas/T-19-…`, `docs/plan.md`, `docs/plan_crm.json` | La ficha y el alcance: «los cobros que ya tocan» en vez de «primer cobro» |

## 4. Conceptos nuevos

**Una transacción que abarca varias tablas.** En T-18 la transacción protegía una sola escritura. Aquí hay cuatro tipos de escritura en tres tablas (`memberships`, `charges`, `contacts` y `contact_stage_changes`). La transacción las convierte en **una sola operación**: o quedan todas o no queda ninguna. Es lo que pide el flujo de la ficha: «las tres acciones se guardan juntas o ninguna». Sin ella, un disco lleno a mitad podría dejar a Ana como cliente sin cobros, o con cobros pero todavía como lead.

**Una transacción se deshace solo si se lanza una excepción.** Con better-sqlite3, si la función de la transacción **termina normalmente**, la transacción se confirma (*commit*), aunque devuelva un `fail(...)`. Solo se deshace (*rollback*) si la función **lanza** un error. Por eso el código sigue una regla: **toda revisión de negocio va antes de la primera escritura**. Las fallas de negocio (plan desactivado, cantidad cambiada, etapa equivocada) salen con `return fail(...)` cuando todavía no se escribió nada. Las fallas de la base, que pueden pasar a mitad, lanzan un error y deshacen todo. Si alguien agregara después una revisión que devuelve `fail` **después** de insertar la membresía, la membresía quedaría guardada: ese es el error que hay que evitar.

**Vista previa que no escribe.** La vista previa y la conversión llaman a la misma función, `planConversion`, que solo lee. Así no pueden calcular distinto: si la vista previa dice 3, la conversión, con el mismo «hoy», también da 3. La vista previa funciona incluso con la base en solo lectura.

**La cantidad esperada como control.** Entre la vista previa y la confirmación pasa tiempo y pueden cambiar cosas: la fecha de la computadora (medianoche), o la fecha de inicio en la pantalla sin volver a pedir la vista previa. La pantalla manda la cantidad que vio el coach (`expectedChargeCount`), y la conversión la compara con lo que calcula en ese momento. Si no coincide, no guarda. Es un **control optimista**: no bloquea nada mientras el coach mira; solo revisa al final que nada haya cambiado.

**El dato importante no viene de la pantalla.** El canal no recibe el monto ni el día: los lee del plan y de la fecha de inicio dentro de la transacción. Aunque la pantalla mandara `amountCents: 1`, se ignora. Es la regla de CLAUDE.md «validá toda entrada en el servidor», llevada un paso más allá: lo que el servidor ya sabe no se le pregunta al cliente.

**Provocar una falla en una prueba con un `TEMP TRIGGER`.** Para probar que no quedan datos a medias hay que hacer fallar la base **después** de algunas escrituras. La prueba crea un *trigger* temporal que aborta el segundo cobro (`RAISE(ABORT, …)`). `TEMP` significa que vive solo en esa conexión de prueba y no toca el esquema real ni las migraciones.

## 5. Por qué se hizo así y no de otra forma

- **Todos los cobros hasta hoy, no solo el primero (decisión 2).** Con una fecha de inicio pasada, crear solo el primero haría que la vista previa dijera 3 y se guardara 1 hasta que exista T-24. Lo que ve el coach tiene que ser lo que se guarda.
- **Membresía igual es error, no aviso (decisión 3).** El flujo dice «no crea otra». Como todavía no se pueden cerrar membresías (T-23), cuenta cualquiera; después contarán solo las activas.
- **El día del cobro es el de inicio (decisión 4).** Un campo menos en la pantalla; D26 deja editarlo después (T-30).
- **Un módulo nuevo `memberships` (decisión 1).** El dato principal es la membresía; cerrar (T-29) y editar el día (T-30) caerán ahí.
- **La cantidad nueva va solo en el mensaje (decisión 11).** La pantalla igual tiene que pedir la vista previa de nuevo para mostrar los cobros.
- **La causa de una falla inesperada no se guarda todavía (decisión 12).** Pasa igual en contactos y planes; se resuelve para todos a la vez en T-60.

## 6. Qué podría romperse

- **Una revisión agregada después de la primera escritura** que devuelva `fail` en vez de lanzar: la transacción se confirmaría con datos a medias (concepto 2).
- **El reloj atrasado no se revisa (decisión 7).** Con la fecha de la computadora atrasada se crean menos cobros; T-24 lo controla cuando exista la última fecha de apertura (T-23).
- **Una fecha de inicio muy vieja crea muchos cobros de una vez** (desde el año 2000, 324). La vista previa lo muestra, pero la pantalla (T-20) tiene que dejarlo bien visible.
- **Cuando T-23 agregue el cierre,** `hasMembershipForPlan` tiene que pasar a contar solo las membresías abiertas; si no, una persona que vuelve no podría usar su plan de antes.
- **La pantalla tiene que mandar la cantidad que de verdad mostró.** Si manda la que calcula por su cuenta, el control deja de servir.

## 7. Tres preguntas de autoevaluación

1. Dentro de la transacción, después de `insertMembership`, alguien agrega: «si el contacto no tiene teléfono, `return fail('phone-required', …)`». ¿Qué queda en la base cuando se convierte a alguien sin teléfono, y cómo se arregla?
2. El coach pide la vista previa el 6 de diciembre a las 23:59 con inicio el 14 de diciembre y ve 0 cobros. Confirma a las 00:01 del 7. ¿Qué responde la conversión y por qué?
3. ¿Por qué el canal de conversión no recibe el monto, si la pantalla ya lo conoce por la vista previa?

### Respuestas

1. Queda una membresía sin cobros y el contacto sigue como lead, porque la función terminó normalmente y la transacción se confirmó. Se arregla moviendo esa revisión antes de la primera escritura (dentro de `planConversion`), o lanzando un error en vez de devolver `fail`.
2. `charge-count-changed` («ahora se crearían 1»). El 7 de diciembre ya entró en la ventana de 7 días del cobro que vence el 14, así que la cantidad pasó de 0 a 1. No se guarda nada y el coach vuelve a ver la vista previa.
3. Porque el monto sale del plan (D7, D24: sin descuentos) y el proceso principal ya lo tiene. Si lo recibiera, una pantalla con un error o un mensaje alterado podría guardar otro precio. Lo que el servidor ya sabe no se le pide al cliente.
