# Apuntes — T-27: anular pagos y cobros con motivo, sin borrar nada

Fecha: 2026-12-08 · PR #59 (integrado el 8 dic 2026) · ficha en [docs/tareas/T-27-anular-pagos-y-cobros.md](../tareas/T-27-anular-pagos-y-cobros.md)

Aquí solo va lo nuevo. «Estado actual más registro de eventos» y los triggers que impiden cambiar eventos, en [T-23](2026-12-07-T-23-migracion-4-pagos-anulaciones-cierre.md). El `UPDATE` con guarda, `changes` y validar la entrada antes de la transacción, en [T-26](2026-12-08-T-26-registrar-pago.md). Contar caracteres como SQLite, en la decisión 12 de T-23.

## 1. Qué se construyó

- El coach ya puede corregir errores de cobro sin borrar nada: anular un pago, anular un cobro y deshacer una anulación, siempre con un motivo.
- Cada corrección cambia el estado del cobro y deja una fila nueva en el historial; las filas viejas nunca cambian.
- Las operaciones que no tienen sentido (anular un cobro pagado, pagar uno anulado, deshacer algo que no está anulado) se rechazan con un mensaje claro. Todavía no hay botones: llegan con la pantalla de cobros (T-28).

## 2. El flujo: el coach anula el pago de Ana que registró por error

Ana tiene el cobro de noviembre (vencía el 15) marcado como pagado el 8 de diciembre, pero el pago era de otra persona.

1. La pantalla (T-28) llama a `window.api.voidPayment({ chargeId: 3, reason: '  Pago de otra persona ' })`.
2. `voidPaymentHandler` lee «hoy» y valida la entrada **fuera** de la transacción: el id con `readId` y el motivo con `validateVoidReason`.
3. `validateVoidReason`:
   1. si no es texto, `reason-invalid`;
   2. si pasa de 800 unidades UTF-16, `reason-too-long`, **antes** de limpiar;
   3. limpia los bordes con `trimBorderBlanks`: queda `'Pago de otra persona'`;
   4. si quedó vacío, `reason-required`;
   5. si tiene un nulo o un carácter mal formado, `reason-invalid`;
   6. si pasa de 200 caracteres contados con `[...motivo].length`, `reason-too-long`;
   7. devuelve el motivo limpio con el tipo `VoidReason`.
4. Abre una transacción `.immediate()` y llama a `voidPayment(db, 3, motivo, hoy)`, de `src/main/charges/voids.ts`.
5. `voidPayment` es `applyVoidTransition` con la transición `PAYMENT_VOID`: busca el cobro, y `checkVoidOperation('void-payment', estado, hoy)` mira la tabla de estados. Está «pagado», así que se permite.
6. `clearChargePayment` hace `UPDATE charges SET paid_on = NULL WHERE id = ? AND paid_on IS NOT NULL AND voided_on IS NULL` y tiene que cambiar exactamente una fila.
7. `insertReasonedEvent` agrega el evento `payment_voided` con el motivo y la fecha de hoy. El evento `payment` original sigue ahí.
8. Vuelve a leer el cobro de la base y calcula su estado: el 15 de noviembre ya pasó, así que queda «vencido».
9. La transacción se confirma y el canal devuelve el cobro «vencido».

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/shared/rules/billing.ts` | `VoidOperation` y `checkVoidOperation`: la tabla de estados de la ficha como código |
| `src/shared/rules/void-reason.ts` | `validateVoidReason` y el tipo `VoidReason` |
| `src/shared/rules/payment.ts` | Tope de largo antes de limpiar la fecha de pago (arreglo de T-26) |
| `src/main/charges/voids.ts` | `voidPayment`, `voidCharge` y `undoChargeVoid`, sin transacción propia, para T-29 |
| `src/main/charges/repository.ts` | Los tres `UPDATE` con guarda y el insert del evento con motivo |
| `src/main/charges/handlers.ts` | Los tres handlers: validación, transacción y respuesta |
| `src/shared/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts` | `charges:voidPayment`, `charges:void` y `charges:undoVoid` |
| `tests/void-reason-rules.test.ts`, `tests/charges-void.test.ts` | Cada celda de la tabla, motivos, tiempo de limpieza, fallas y composición |

## 4. Conceptos nuevos

**Máquina de estados.** Un cobro solo puede estar en uno de cuatro estados (pendiente, vencido, pagado, anulado), y cada operación lo lleva de uno a otro o se rechaza. La ficha lo escribe como una tabla: filas = estado actual, columnas = operación, celda = estado nuevo o error. `checkVoidOperation` es esa tabla en código, y las pruebas tienen una por celda. La ventaja de pensarlo así es que no queda ninguna combinación sin decidir: si se agrega una operación, se agrega una columna y hay que llenar todas sus celdas.

**Defensa en tres capas.** «Pagado y anulado a la vez» no puede pasar por tres razones independientes: la **regla** (`checkVoidOperation` rechaza anular un cobro pagado), la **guarda del `UPDATE`** (`markChargeVoided` exige `paid_on IS NULL`) y el **`CHECK` de la base** (T-23). Si un error de código salteara la primera, la segunda cambia cero filas y se deshace todo; si alguien escribiera SQL a mano, la tercera lo rechaza. El verificador probó las 1024 secuencias de cinco operaciones y ninguna llegó a ese estado.

**Una tabla de transiciones en vez de tres copias.** Las tres operaciones hacen lo mismo: leer, revisar, actualizar, agregar evento, releer. Solo cambian tres cosas: qué operación se revisa, qué evento se agrega y qué `UPDATE` se corre. `VoidTransition` guarda esas tres cosas, y `applyVoidTransition` hace el resto una sola vez. Así una corrección en el flujo se hace en un solo lugar.

**Funciones que se componen dentro de otra transacción.** `voidPayment` y compañía **no abren** transacción. El handler abre una y las llama adentro. T-29 (cerrar membresía) va a abrir la suya y llamar a `voidCharge` varias veces, una por cada cobro posterior que el coach elija anular. Si algo falla a mitad, se deshace todo el cierre, no solo una anulación. Si cada función abriera su propia transacción, el cierre no podría ser «todo o nada».

**Un tipo que prueba que algo ya se validó.** `VoidReason` es un `string` con una marca (`brand`) que solo `validateVoidReason` puede poner. Las funciones de `voids.ts` piden un `VoidReason`, no un `string`. Si T-29 intentara pasarles un texto sin validar, TypeScript no compila. Es la misma idea que `IsoDate` de T-16, usada aquí para obligar a pasar por la validación.

**Una expresión regular que tarda «al cuadrado».** La limpieza de bordes usa `^X+|X+$` (espacios al principio o al final). Con un texto como `'a' + 160 000 espacios + 'a'`, la parte `X+$` prueba desde cada espacio del medio, recorre todos los que siguen, llega a la `a` final y falla; y vuelve a empezar desde el siguiente. Son unos 160 000 × 160 000 / 2 pasos: 18 segundos con la app congelada, porque el proceso principal hace una cosa a la vez. La solución no fue cambiar la expresión, sino **no dársela**: un motivo de más de 800 unidades ya es demasiado largo, y se rechaza antes de limpiar. Contactos ya lo hacía; el verificador lo encontró en el motivo y en la fecha de pago de T-26.

**Caracteres que JavaScript acepta y la base no.** Un emoji ocupa dos «mitades» en JavaScript (un par sustituto). Si llega una mitad sola, JavaScript la guarda sin quejarse, pero SQLite la reemplaza por «�» al guardarla: lo guardado no es lo que se escribió. `/\p{Cs}/u` encuentra esas mitades sueltas y se rechazan con `reason-invalid`.

## 5. Por qué se hizo así y no de otra forma

- **Motivo limpio en los bordes (decisión 1).** La limpieza de la regla es más amplia que la de la base, así que todo lo que la regla acepta la base también lo acepta. Una prueba lo comprueba con cada carácter de 0 a 0xFFFF.
- **La fecha de la anulación es hoy (decisión 2).** Es un hecho de la app, no del cliente.
- **Funciones sin transacción para T-29 (decisión 3).** Ver el concepto de composición.
- **Sin canal de historial (decisión 4).** Lo agrega T-28 si la pantalla lo necesita.
- **Tres canales y no uno con `kind` (decisión 5).** Como `plans:deactivate` y `plans:reactivate`: cada uno valida lo suyo.
- **El nulo en los bordes se limpia; tabulación y salto de línea en el medio se aceptan (decisión 6).** Igual que la limpieza de contactos; un motivo puede tener dos líneas.
- **Tamaño aceptado (decisión 6).** ~990 líneas, 72 % pruebas; dividirlo no mejoraba el código.

## 6. Qué podría romperse

- **Que T-29 abra una transacción por cobro** en vez de una para todo el cierre: un corte a mitad dejaría la membresía cerrada con algunos cobros anulados y otros no.
- **Que alguien cambie `[...motivo].length` por `.length`:** rechazaría motivos con emojis que la base acepta.
- **Que alguien saque el tope de 800 «porque la regla de 200 ya lo cubre»:** vuelve la limpieza cuadrática, porque el tope está antes de limpiar y la regla de 200 después.
- **Que T-28 no muestre `reason-invalid`:** el coach vería un error sin explicación al pegar un texto raro.
- **Una fecha de pago con más de 100 espacios** ahora da «formato» en vez de «falta la fecha». Es el costo aceptado de no limpiarla.

## 7. Tres preguntas de autoevaluación

1. Un cobro está anulado. El coach quiere cobrarlo. ¿Qué operaciones hace, en qué orden, y cuántos eventos quedan para ese cobro al final?
2. T-29 cierra una membresía y anula tres cobros posteriores dentro de una transacción. Al anular el tercero, el disco se llena. ¿Qué queda guardado?
3. ¿Por qué el tope de 800 unidades va antes de `trimBorderBlanks` y el de 200 caracteres después?

### Respuestas

1. Primero deshace la anulación (`undoChargeVoid`, con motivo) y después lo paga (`payCharge`). Quedan tres eventos: `charge_voided`, `charge_void_undone` y `payment`. Pagarlo directo da `charge-voided`.
2. Nada: ni el cierre ni ninguna de las tres anulaciones. Las funciones de `voids.ts` no tienen transacción propia; corren dentro de la de T-29, que se deshace entera al fallar el disco.
3. El de 800 protege la limpieza, que es lenta con textos enormes: tiene que ir antes para que la limpieza nunca reciba uno. El de 200 es la regla de negocio y se mide sobre el motivo ya limpio, porque los espacios de los bordes no se guardan y no deberían contar.
