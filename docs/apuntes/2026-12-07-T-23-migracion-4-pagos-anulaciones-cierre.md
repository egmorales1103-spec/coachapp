# Apuntes — T-23: migración 4, pagos, anulaciones y cierre de membresía

Fecha: 2026-12-07 · PR #51 · ficha en [docs/tareas/T-23-migracion-4-pagos-anulaciones-cierre.md](../tareas/T-23-migracion-4-pagos-anulaciones-cierre.md)

Aquí solo va lo nuevo. Cómo corre una migración y la copia previa están en [T-05](2026-11-24-T-05-migraciones-al-abrir.md) y [T-06](2026-11-26-T-06-copia-previa-a-migrar.md). El índice único parcial, en [T-10](2026-12-01-T-10-migracion-2-contacto.md). La restricción `UNIQUE` compuesta, la afinidad `INTEGER` e `INSERT OR REPLACE`, en [T-17](2026-12-04-T-17-migracion-3-planes-membresias-cobros.md). La transacción que se deshace solo si se lanza un error, en [T-19](2026-12-04-T-19-convertir-a-cliente.md).

## 1. Qué se construyó

- La base ya puede guardar que un cobro se pagó o se anuló, con su fecha, y conserva el historial de cada pago, anulación y corrección, con su motivo. Nada se borra.
- También guarda cuándo se cerró una membresía y la última vez que se abrió la app.
- Todavía no hay botones para pagar, anular ni cerrar: llegan en T-26, T-27 y T-29. Esta tarea prepara la base para que, cuando lleguen, no se pueda guardar algo imposible, como un cobro pagado y anulado a la vez.

## 2. El flujo: Gabriel abre la app con una base en versión 3

1. `openDatabase` ve que la base está en la versión 3 y hay una migración pendiente, la 4. Hace la copia previa (`datos.db.desde-v3-…`), como en T-06.
2. La migración 4 corre dentro de una transacción. Lo primero que hace es **buscar dos membresías del mismo contacto y plan**. Si las hay, lanza un `MigrationError` con un mensaje claro y no toca nada.
3. Agrega `paid_on` y `voided_on` a `charges`. La segunda columna lleva el `CHECK` que impide tener las dos llenas. Después crea el índice por `paid_on`.
4. Crea `charge_events` con sus tres triggers: no modificar, no borrar y no reemplazar.
5. Agrega `closed_on` a `memberships` y el índice único parcial de «una sola activa por contacto y plan».
6. Crea `app_state`, le inserta su única fila con `last_seen_on` vacío y le pone el trigger que impide borrarla.
7. Si cualquiera de esos pasos falla, la transacción deshace todo: la base queda en la versión 3, sin columnas ni tablas nuevas, y el mensaje avisa que hay una copia.
8. Si todo sale bien, la base queda en la versión 4. Los cobros que ya existían siguen igual, con `paid_on` y `voided_on` vacíos, así que el detalle del contacto los muestra como antes: pendientes o vencidos.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/main/db/migrations/004-payments-voids-closing.ts` | La migración: columnas, tablas, índices y triggers nuevos |
| `src/main/db/migrations/index.ts` | Agrega la migración 4 a la lista |
| `src/shared/rules/billing.ts` | `VOID_REASON_MAX_LENGTH = 200`, el largo del motivo que comparten la base y la regla de T-27 |
| `src/shared/membership.ts` | `Charge` suma `paid_on` y `voided_on` |
| `src/main/memberships/handlers.ts` | `listForContact` usa las columnas nuevas para el estado del cobro |
| `src/main/memberships/repository.ts` | «Membresía igual» pasa a ser «igual y activa» (`closed_on IS NULL`) |
| `tests/migration-004-…test.ts` | 67 pruebas: datos que sobreviven, valores prohibidos, triggers y fallas a mitad |
| `tests/migration-003-…test.ts` | El caso «de la 2 a la 3» abre con la lista hasta la 3, para no seguir de largo hasta la 4 |

## 4. Conceptos nuevos

**Estado actual más registro de eventos.** Para cada cobro hay dos preguntas distintas: «¿cómo está ahora?» y «¿qué le pasó?». La primera la contestan dos columnas de `charges`, `paid_on` y `voided_on`, que se llenan y se vacían. La segunda la contesta `charge_events`, donde **solo se agregan filas**: un pago, un pago anulado, una anulación, una anulación deshecha. Si el coach registra un pago por error y lo anula, `paid_on` vuelve a quedar vacío, pero en `charge_events` quedan dos filas que cuentan lo que pasó y por qué. El estado actual sirve para listar y sumar rápido; el registro cumple D11 («lo equivocado se anula, nunca se borra»). T-26 y T-27 escribirán las dos cosas en la misma transacción.

**Un `CHECK` que mira otra columna, agregado con `ALTER TABLE`.** SQLite no deja agregar con `ALTER TABLE` un `CHECK` **de tabla**, el que va al final de la definición. Pero sí deja agregar una columna con un `CHECK` **de columna**, y ese `CHECK` puede nombrar otra columna de la misma fila. Así, `voided_on` lleva `CHECK (paid_on IS NULL OR voided_on IS NULL)` y no hizo falta reconstruir la tabla. La base revisa la regla en cada `INSERT` y en cada `UPDATE`, también cuando se llena una columna y después la otra.

**Triggers que defienden una regla.** En T-13 usamos triggers en las pruebas para provocar fallas. Aquí son parte del esquema: un `BEFORE UPDATE` y un `BEFORE DELETE` sobre `charge_events` ejecutan `RAISE(ABORT, 'mensaje')`, que cancela la sentencia y deshace lo que llevaba. Así la base defiende D11 aunque el código se equivoque.

**`REPLACE` se salta el trigger de borrado.** `REPLACE INTO` (o `INSERT OR REPLACE`) con un `id` que ya existe **borra** la fila vieja y pone la nueva. Pero ese borrado interno no dispara los triggers `DELETE`, salvo que se active `PRAGMA recursive_triggers`, que está apagado. El verificador lo encontró: una anulación con motivo se convertía en un pago. Se cerró con un tercer trigger, `BEFORE INSERT … WHEN NEW.id > 0 AND EXISTS (fila con ese id)`. No se activó `recursive_triggers` porque cambiaría el comportamiento de todas las tablas.

**El id que todavía no existe.** En un `BEFORE INSERT`, cuando el id lo va a asignar SQLite, el trigger lo ve como **-1**. Con la primera versión del trigger, si alguna vez se guardaba un evento con `id = -1`, cada insert normal «chocaba» con él y quedaban bloqueados todos los eventos nuevos, para siempre. Por eso `charge_events` exige `id > 0` y el trigger solo mira ids positivos.

**Una tabla de una sola fila.** `app_state` guarda un único dato de la app, no de un contacto. `id INTEGER PRIMARY KEY CHECK (id = 1)` hace que solo pueda existir la fila 1; la migración la inserta y un trigger impide borrarla. Así T-24 puede hacer siempre `UPDATE app_state SET last_seen_on = ?` sin preguntar si la fila existe.

**Hasta dónde defiende la base.** La base defiende contra errores que el código puede cometer de verdad: un cobro pagado y anulado, borrar historial, dos membresías activas iguales. No defiende contra SQL armado a mano: `DROP TRIGGER` se salta todo, y un id explícito enorme traba `AUTOINCREMENT` (decisión 14). Ese límite es razonable porque hay un solo usuario y el único que escribe en la base es nuestro código, que nunca manda ids.

**Contar caracteres no es contar `.length`.** SQLite cuenta caracteres Unicode: un emoji vale 1. JavaScript cuenta unidades UTF-16 con `.length`: un emoji vale 2. Si T-27 revisara el motivo con `.length`, rechazaría motivos que la base acepta. Tiene que contar con `[...texto].length` (decisión 12).

## 5. Por qué se hizo así y no de otra forma

- **El estado en `charges` y no en tablas aparte (decisión 1).** Con `payments` y `charge_voids` separadas, «no pagado y anulado» cruzaría dos tablas y solo se podría garantizar con triggers. Un `CHECK` de fila es más simple de explicar y de probar.
- **El monto del pago no se guarda (decisión 7).** Sin pagos parciales, lo pagado es siempre el monto del cobro. Guardarlo otra vez abriría la puerta a que no coincidan.
- **Cierre sin motivo y sin comparar con el inicio (decisión 4).** D28 no pide motivo. La regla «se cierra hoy o antes» depende de la fecha de hoy, que la base no conoce: la revisa T-29.
- **Revisar las membresías duplicadas antes de crear el índice.** El índice fallaría igual, pero con un mensaje genérico de SQLite. La revisión previa da un mensaje claro y sin datos personales.
- **Los ajustes a canales entraron aquí (decisión 8).** Sin ellos, en cuanto T-26 registre un pago, el detalle seguiría mostrando el cobro como «pendiente».

## 6. Qué podría romperse

- **Que el estado y el registro no coincidan.** La base no revisa que `paid_on` corresponda a un evento `payment`. Si T-26 o T-27 escriben uno sin el otro, quedan desparejos. Por eso los dos van en la misma transacción, y T-34 compara totales calculados a mano.
- **Que T-27 cuente el motivo con `.length`** (concepto de los caracteres).
- **Que alguien borre un cobro con eventos.** La clave foránea con `RESTRICT` lo impide, pero un cobro **sin** eventos sí se puede borrar. Hoy ningún código borra cobros, y no debería.
- **Abrir la app desde una rama vieja.** Una base en versión 4 no abre con código que solo conoce hasta la 3: aparece el aviso de base más nueva. Pasó durante la prueba manual mientras T-23 no estaba en `main`.

## 7. Tres preguntas de autoevaluación

1. El coach registra un pago por error el 5 de diciembre y lo anula el 6. ¿Qué queda en `charges` y qué queda en `charge_events`?
2. Ya había un trigger que impide borrar eventos. ¿Por qué `REPLACE INTO charge_events` con un id existente podía reescribir uno igual?
3. T-19 ya revisaba en el código que no hubiera una membresía igual. ¿Qué agrega el índice único parcial de la base?

### Respuestas

1. En `charges`, el cobro queda con `paid_on` y `voided_on` vacíos: vuelve a estar pendiente o vencido (D27). En `charge_events` quedan dos filas: un `payment` del 5 de diciembre sin motivo y un `payment_voided` del 6 con su motivo.
2. Porque `REPLACE` borra la fila vieja por dentro, y ese borrado no dispara los triggers de `DELETE` mientras `recursive_triggers` esté apagado. Por eso hizo falta un trigger `BEFORE INSERT` que rechace un id que ya existe.
3. Que la regla no dependa de que el código se acuerde de revisarla. Si mañana otra función crea membresías sin pasar por la revisión, o si un error deja pasar dos conversiones a la vez, la base rechaza la segunda membresía activa igual. Además, la regla ahora mira solo las **activas**: una membresía cerrada no impide abrir otra con el mismo plan.
