# Apuntes — T-26: registrar un pago

Fecha: 2026-12-08 · PR #57 (integrado el 8 dic 2026) · ficha en [docs/tareas/T-26-registrar-pago.md](../tareas/T-26-registrar-pago.md)

Aquí solo va lo nuevo. Cómo viaja un canal y `Result`, en [T-08](2026-12-01-t08-canales-contactos.md) y [T-11](2026-12-02-T-11-reglas-canales-contacto.md). `chargeStatus` y los cuatro estados del cobro, en [T-16](2026-11-26-T-16-reglas-dinero-calendario.md). Que una transacción solo se deshace si se lanza un error, y el monto que no viene de la pantalla, en [T-19](2026-12-04-T-19-convertir-a-cliente.md). Las columnas `paid_on` y `voided_on`, la tabla `charge_events` y «estado actual más registro de eventos», en [T-23](2026-12-07-T-23-migracion-4-pagos-anulaciones-cierre.md).

## 1. Qué se construyó

- El coach ya puede marcar un cobro como pagado, con la fecha en que recibió la plata.
- Sin fecha, con una fecha futura, o si el cobro ya estaba pagado o anulado, no se guarda nada y la app explica por qué.
- El pago queda en dos lugares a la vez: el cobro dice «pagado» y el historial anota el pago. Todavía no hay botón: llega con la pantalla de cobros (T-28).

## 2. El flujo: el coach registra que Ana pagó diciembre hoy, 8 de diciembre

1. La pantalla (T-28) llama a `window.api.payCharge({ chargeId: 4, paidOn: '2026-12-08' })`.
2. `payChargeHandler` lee «hoy» con `readToday(localToday)`: `2026-12-08`, en fecha local.
3. `validatePaymentRequest` revisa la entrada **sin tocar la base**: que `chargeId` sea un entero positivo y que `paidOn` exista, no esté en blanco, tenga formato de fecha real y no sea posterior a hoy (`validatePaidOn`). Si hay problemas en los dos campos, devuelve los dos errores juntos.
4. Abre una transacción `.immediate()`.
5. Dentro, busca el cobro 4 (`findChargeById`). Si no existe, `charge-not-found`.
6. `validatePayment` mira el estado del cobro con `chargeStatus`: si ya está «pagado», `charge-already-paid`; si está «anulado», `charge-voided` («primero hay que deshacer la anulación»). Ninguna de estas salidas escribió nada.
7. `markChargePaid` hace `UPDATE charges SET paid_on = ? WHERE id = ? AND paid_on IS NULL AND voided_on IS NULL` y devuelve cuántas filas cambió. Tiene que ser exactamente 1; si no, lanza un error y se deshace todo.
8. `insertPaymentEvent` agrega a `charge_events` un evento `payment` con `occurred_on` = la fecha del pago y `created_on` = hoy.
9. Arma la respuesta: el mismo cobro, ahora con `paid_on` y estado «pagado». La transacción se confirma con la columna y el evento juntos.
10. Si el coach hace doble clic, la segunda llamada encuentra el cobro ya pagado en el paso 6 y responde `charge-already-paid`, sin un segundo evento.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/shared/rules/payment.ts` | Regla pura: `validatePaidOn` (fecha) y `validatePayment` (fecha y estado del cobro) |
| `src/main/charges/handlers.ts` | `payChargeHandler`: validación, transacción y respuesta |
| `src/main/charges/repository.ts` | Consultas: buscar el cobro, marcarlo pagado y agregar el evento. Recibe `CHARGE_COLUMNS` y `chargeStateOf`, que antes estaban en `memberships` |
| `src/main/handler-input.ts` | `readId` y `readToday`, movidos desde `memberships/handlers.ts` para compartirlos |
| `src/main/memberships/handlers.ts` y `repository.ts` | Importan lo que se movió; su comportamiento no cambia |
| `src/shared/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts` | El canal `charges:pay` y el método `payCharge` |
| `tests/payment-rules.test.ts`, `tests/charges-pay.test.ts` | Reglas de la fecha, el canal, doble pago, reloj local real y fallas de la base |

## 4. Conceptos nuevos

**El `UPDATE` que se cuida solo.** El paso 6 ya revisó que el cobro no estuviera pagado, pero el `UPDATE` lo vuelve a exigir en su `WHERE` (`paid_on IS NULL AND voided_on IS NULL`). Si por cualquier razón el cobro cambió entre la lectura y la escritura, el `UPDATE` no encuentra la fila y cambia **cero** filas. `run(...).changes` dice cuántas cambió, y el código exige que sea 1. Es una técnica que se llama *compare-and-set*: «cambialo solo si sigue como lo vi». Con la transacción `immediate` ese caso no debería darse (nadie más puede escribir mientras tanto), así que es una segunda cerradura: si algún día alguien saca la transacción, el doble pago igual no pasa.

**Validar la entrada antes de abrir la transacción, y el estado adentro.** Hay dos tipos de revisión. La de la **entrada** (¿la fecha es una fecha?, ¿el id es un número?) no depende de la base y se hace afuera: un error de tipeo no abre ni bloquea nada. La del **estado** (¿ya está pagado?) depende de la base y se hace **adentro**, porque solo dentro de la transacción la respuesta sigue siendo cierta al momento de escribir. Si se leyera el estado afuera, otro pago podría colarse entre la lectura y la escritura. Un efecto de este orden: si el cobro no existe y además la fecha es de mañana, el coach ve primero el error de la fecha.

**«En blanco» no es «mal escrito».** Una fecha con solo espacios (`"   "`) antes daba «la fecha debe tener el formato AAAA-MM-DD»; ahora da «elegí la fecha», igual que si faltara. Para decidirlo se usa `trimBorderBlanks` (la misma limpieza de contactos, que reconoce espacios e invisibles), pero **solo para preguntar si quedó vacía**. Lo que se valida después es el texto original: `" 2026-12-08"`, con un espacio delante, sigue siendo un formato malo y no se recorta en silencio. Recortar datos sin avisar es cómo se cuelan errores difíciles de encontrar.

**Probar con el reloj real, en hora local.** Casi todas las pruebas inyectan «hoy» como texto. Eso prueba la regla, pero no que el canal use la fecha local. La prueba nueva congela el reloj del sistema con `vi.useFakeTimers` y `vi.setSystemTime(new Date(2026, 11, 8, 23, 30))`: ese constructor usa la **hora local** (las 23:30 en Costa Rica son las 05:30 del 9 en UTC). Sin inyectar nada, pagar con fecha del 9 da `paid-on-future` y con la del 8 se acepta. Ojo: en una computadora configurada en UTC esta prueba pasaría igual con un error, porque ahí local y UTC coinciden.

**Prueba de mutación: comprobar que la prueba sirve.** Que una prueba pase no dice que detecte el error que debe detectar. El implementador hizo dos experimentos: sacó la transacción del handler y cambió `localToday` por una fecha UTC. En cada caso falló exactamente la prueba que tenía que fallar, y después restauró el código. Romper el código a propósito para ver si la prueba se da cuenta se llama **prueba de mutación**.

**Falla real, no simulada.** Una prueba hace fallar el evento con un *mock* (se reemplaza una función para que lance). Otra, agregada tras la verificación, crea un `TRIGGER` que aborta cualquier inserción en `charge_events`: es SQLite el que falla de verdad, después de que el `UPDATE` ya corrió. Las dos confirman lo mismo (ni columna sin evento ni evento sin columna), pero la segunda no depende de cómo está escrito el código por dentro.

## 5. Por qué se hizo así y no de otra forma

- **Cualquier fecha hasta hoy (decisión 1).** El coach puede haber cobrado al firmar, antes del inicio de la membresía. Poner un tope rechazaría un caso real.
- **Un cobro anulado se rechaza (decisión 2).** Para cobrarlo hay que deshacer la anulación con motivo (T-27); así queda el rastro de por qué volvió a valer. Además el `CHECK` de T-23 no deja tener las dos fechas.
- **Devuelve el cobro con su estado (decisión 3), con el tipo `ContactCharge` que ya existía.** T-28 lo pinta igual que la lista, sin volver a pedirla.
- **Módulo `charges` (decisión 4).** `memberships` ya tenía 250 líneas, y T-27 suma anular aquí mismo.
- **No se guarda el monto.** Sin pagos parciales (D11), lo pagado es siempre el monto del cobro. Si la pantalla manda un monto, se ignora.
- **Helpers en `handler-input.ts`.** `readId` y `readToday` los necesitan todos los canales; copiarlos haría que se separen con el tiempo.

## 6. Qué podría romperse

- **Que alguien saque `AND paid_on IS NULL` del `UPDATE`** porque «ya se revisó antes»: se pierde la segunda cerradura contra el doble pago.
- **Que T-27 escriba la columna sin el evento, o al revés.** Columna y evento van siempre en la misma transacción.
- **Que la pantalla (T-28) proponga «hoy» con `toISOString()`.** De noche daría mañana, y el canal la rechazaría como futura.
- **El mensaje para fechas anteriores al 2000** dice «la fecha no existe en el calendario», que confunde. Viene de `parseIsoDate` y se corrige en una tarea aparte, para toda la app.
- **Dos tareas en paralelo que mueven lo mismo.** T-24 y T-26 sacaron `readToday` de `memberships/handlers.ts` a archivos distintos (`clock.ts` y `handler-input.ts`). Al integrar la segunda hubo que reescribir la rama sobre `main` (rebase y push forzado de la rama, nunca de `main`) y dejarla en un solo lugar, `handler-input.ts`. Lección: cuando dos tareas paralelas van a necesitar el mismo helper, conviene acordar antes dónde vive.

## 7. Tres preguntas de autoevaluación

1. El coach hace doble clic en «pagar». Las dos llamadas llegan casi juntas. ¿Cuántos eventos `payment` quedan y qué responde la segunda llamada?
2. El cobro 9 no existe. El coach manda `{ chargeId: 9, paidOn: '2026-12-09' }` el 8 de diciembre. ¿Qué error ve y por qué ese y no el otro?
3. A las 23:30 del 8 de diciembre, alguien cambia `localToday` por `new Date().toISOString().slice(0, 10)`. ¿Qué pasa si el coach paga con fecha del 8? ¿Y con la del 9?

### Respuestas

1. Uno. Las transacciones `immediate` van de a una: la primera marca el cobro y agrega el evento; la segunda, al leer el cobro adentro de su transacción, lo encuentra pagado y responde `charge-already-paid` sin escribir nada.
2. `paid-on-future`. La fecha se valida antes de abrir la transacción, sin mirar la base; el cobro se busca después, adentro. Como la fecha ya falla, nunca se llega a buscar el cobro.
3. En UTC ya es 9 de diciembre. Con fecha del 8 se acepta (no es futura para nadie). Con la del 9 también se acepta, aunque en Costa Rica todavía es el 8: se guardaría un pago con fecha futura, contra D27. Es exactamente lo que detecta la prueba del reloj local.
