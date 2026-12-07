# Ficha de tarea — T-23: migración 4, pagos, anulaciones y cierre de membresía

Estado: **aprobada (7 dic 2026): esquema y decisiones 1 a 9 como se propusieron** · CRM: CD-T-23 en `docs/plan_crm.json` · Entrega 2 · Tamaño S · Verificador independiente: **sí** · Revisión humana: **sí** (migración y dinero) · **Aprobación previa: sí** (crear o correr migraciones)

## Objetivo

Agregar a la base lo que falta para cobrar: **el pago de un cobro**, **la anulación con motivo** (de un pago o de un cobro, y deshacerla) y **el cierre de una membresía**, sin borrar nunca nada (D11) y con la garantía de D27: **la base no acepta un cobro pagado y anulado a la vez**. También guarda la última fecha en que se abrió la app, que T-24 necesita para detectar el reloj retrocedido (D20). Esquema y restricciones, más dos ajustes chicos a canales existentes que dependen de las columnas nuevas (decisión 8). Las reglas y canales de pagar, anular y cerrar llegan en T-26, T-27 y T-29.

## Depende de

- T-17 integrada (migración 3). D11, D27 y D28 aprobadas.
- **Antes de programar, Gabriel aprueba el esquema y las decisiones de abajo.**
- Las migraciones van de a una: ninguna otra en curso. T-21 corre en paralelo y no toca migraciones.
- Le siguen T-24 (generar al abrir), T-26 (pagar), T-27 (anular) y T-29 (cerrar).

## Punto de entrada

- `src/main/db/migrations/index.ts`: agregar `version: 4` en `src/main/db/migrations/004-payments-voids-closing.ts`. Las migraciones 1 a 3 **no se editan**.
- Reutilizar el estilo de la migración 3 (`dateChecks`, `CHECK` de texto no vacío con `INVISIBLE_AND_SPACE_CODE_POINTS`); el largo máximo del motivo sale de `src/shared/rules`, como `PLAN_NAME_MAX_LENGTH`.
- Ajustes: `chargesByMembership` en `src/main/memberships/handlers.ts` y la consulta de «membresía igual» en `src/main/memberships/repository.ts`.
- Pruebas: `tests/migration-004-payments-voids-closing.test.ts`, con una base en versión 3 que ya tenga contactos, planes, membresías y cobros; y las pruebas existentes de memberships ampliadas.

## Esquema propuesto

```
charges (columnas nuevas, decisión 1)
  paid_on        TEXT NULL, AAAA-MM-DD      fecha del pago vigente (vacío = sin pagar)
  voided_on      TEXT NULL, AAAA-MM-DD      fecha de la anulación vigente (vacío = no anulado)
  CHECK (paid_on IS NULL OR voided_on IS NULL)        ← D27: nunca pagado y anulado a la vez

charge_events (nueva, solo se agregan filas; decisión 2)
  id             INTEGER PK
  charge_id      INTEGER NOT NULL → charges(id) ON DELETE RESTRICT
  kind           TEXT NOT NULL IN ('payment', 'payment_voided', 'charge_voided', 'charge_void_undone')
  occurred_on    TEXT NOT NULL, AAAA-MM-DD  fecha del pago, o de la anulación o su corrección
  reason         TEXT NULL, 1..200 caracteres sin solo espacios
  created_on     TEXT NOT NULL, AAAA-MM-DD
  CHECK (kind = 'payment' AND reason IS NULL  OR  kind <> 'payment' AND reason IS NOT NULL)
  índice (charge_id)

memberships (columna nueva)
  closed_on      TEXT NULL, AAAA-MM-DD      (vacío = activa; decisión 4)
  índice único parcial (contact_id, plan_id) WHERE closed_on IS NULL   (decisión 5)

app_state (nueva, una sola fila; decisión 6)
  id             INTEGER PK CHECK (id = 1)
  last_seen_on   TEXT NULL, AAAA-MM-DD
```

Índice extra: `charges(paid_on)`, para «ingresos del mes por fecha de pago» (D13, T-35).

## Alcance

Entra:
- La migración 4 con el esquema de arriba, con `CHECK` de tipo y formato iguales a los de la migración 3.
- Triggers que impiden `UPDATE` y `DELETE` en `charge_events` (decisión 3).
- `memberships:listForContact` lee `paid_on` y `voided_on` para el estado del cobro (nota del 4 dic 2026 en el plan).
- La revisión de «membresía igual» de `memberships:convert` pasa a «igual y **activa**» (`closed_on IS NULL`), como dijo la decisión 3 de T-19.
- Prueba de que los datos de la versión 3 sobreviven y de que se genera la copia previa (T-06).

No entra:
- Registrar pagos (T-26), anular y corregir (T-27), cerrar membresías (T-29), pantallas (T-28, T-31).
- Usar `last_seen_on` para generar cobros (T-24): T-23 solo crea la tabla con su fila.
- Pagos parciales (D11) o montos de pago distintos al del cobro (decisión 7).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen.

Caso normal
- Una base en versión 3 con contactos, planes, membresías y cobros queda en versión 4 con todo intacto: cobros sin pagar ni anular, membresías activas, `app_state` con una fila y `last_seen_on` vacío.
- Se genera la copia previa con la versión 3 antes de migrar.
- Se puede guardar un cobro pagado (`paid_on`) con su evento `payment`; un cobro anulado con su evento `charge_voided` y motivo; y deshacer la anulación con `charge_void_undone` y motivo.
- Un cobro anulado sigue ocupando su periodo: no entra otro con la misma membresía y periodo (D27).
- `memberships:listForContact` muestra «pagado» y «anulado» según las columnas nuevas, y «pendiente» o «vencido» como hasta ahora.
- Con una membresía del mismo contacto y plan **cerrada**, la conversión crea una nueva; con una **activa**, sigue dando `duplicate-membership`.

Dato inválido o faltante
- Un cobro con `paid_on` y `voided_on` a la vez: rechazado por la base, por `INSERT` y por `UPDATE` (D27).
- Fechas con formato malo o inexistentes (`2026-02-30`) en `paid_on`, `voided_on`, `closed_on`, `occurred_on` o `last_seen_on`: rechazadas.
- Evento con `kind` fuera de la lista, de un cobro que no existe, anulación sin motivo, motivo vacío o solo espacios, motivo de más de 200 caracteres, o `payment` con motivo: rechazado.
- Modificar o borrar un evento: rechazado por el trigger.
- Una segunda fila en `app_state`: rechazada.
- Dos membresías activas del mismo contacto y plan: rechazadas por el índice; una activa y otra cerrada: aceptadas.

Servicio externo caído
- Falla a la mitad (simulada después de agregar las columnas de `charges`): la base queda en versión 3, sin columnas ni tablas nuevas, y la copia previa abre con los mismos datos.
- Una base en versión 3 que ya tiene dos membresías iguales (no debería pasar, T-19 lo impide, pero se prueba): la migración falla con un mensaje claro, se deshace entera y la copia queda guardada.
- Disco lleno al copiar: no se migra (T-06 ya lo garantiza; se prueba con esta migración real).

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio.
- Verificador independiente: recibe solo la ficha. Intenta guardar un cobro pagado y anulado por cualquier camino (`INSERT`, `UPDATE`, uno y después el otro), borrar o editar un evento, anular sin motivo, crear dos membresías activas iguales y romper la migración a la mitad.
- Prueba manual: `npm run dev` sobre la base de desarrollo; ver la copia previa, `user_version = 4` y que los cobros del detalle del contacto siguen igual.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas sin contar pruebas, rama `feat/migracion-4-pagos`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte con los conceptos nuevos (estado actual más registro de eventos, `ALTER TABLE ADD COLUMN` con `CHECK`, índice único parcial, trigger que impide modificar).

## Decisiones de diseño (aprobadas por Gabriel el 7 dic 2026, tal como se recomendaron)

1. **Dónde vive el estado del cobro.** Recomendado: **dos columnas en `charges`** (`paid_on`, `voided_on`) y un `CHECK` en la misma fila que impide tenerlas las dos. Es la forma más simple de que **la base** cumpla D27, como pide el plan, y el dashboard suma una sola tabla. Alternativa: tablas `payments` y `charge_voids` separadas; entonces la regla «no pagado y anulado» cruza dos tablas y solo se puede garantizar con triggers, más difíciles de explicar y de probar.
2. **Historial sin borrar (D11).** Como las columnas de la decisión 1 se vacían al anular un pago o deshacer una anulación, el historial va aparte: **`charge_events`**, donde solo se agregan filas (pago, pago anulado, cobro anulado, anulación deshecha), con fecha y motivo. T-26 y T-27 escriben la columna y el evento en la misma transacción. Alternativa: solo columnas, perdiendo el rastro de qué se anuló y por qué, que D11 no permite.
3. **Eventos que no se cambian.** Recomendado: **triggers** `BEFORE UPDATE` y `BEFORE DELETE` en `charge_events` que abortan con un mensaje claro. Es el único lugar donde la base defiende D11 de un error de código. Cuesta dos sentencias cortas.
4. **Cierre de la membresía.** Recomendado: `closed_on` con fecha, **sin motivo** (D28 no lo pide) y **sin `CHECK` de orden contra `start_on`**: una membresía con inicio futuro que se cierra antes de empezar es la forma de cancelarla, y la regla «hoy o antes» depende de la fecha de hoy, que la base no conoce; la revisa T-29. Que una cerrada no se reabra (D28) también lo revisa T-29.
5. **«Membresía igual» en la base.** Recomendado: el **índice único parcial** `(contact_id, plan_id) WHERE closed_on IS NULL` que la decisión 5 de T-17 dejó para aquí, como el de «un seguimiento pendiente» de la migración 2. Si una base vieja ya tuviera dos iguales, la migración falla y se deshace con la copia guardada, en vez de elegir cuál cerrar.
6. **Última apertura (D20).** Recomendado: tabla `app_state` de **una sola fila** (`CHECK (id = 1)`), como dijo la decisión 7 de T-17, con `last_seen_on` vacío hasta que T-24 lo use. Una tabla de configuración clave-valor sería más general, pero hoy solo hay un dato.
7. **Monto del pago.** Recomendado: **no guardarlo**. Sin pagos parciales (D11), lo pagado es siempre el `amount_cents` del cobro, ya guardado y fijo. Guardarlo de nuevo abriría la puerta a que no coincidan.
8. **Ajustes a canales existentes dentro de T-23.** Recomendado: sí, los dos (estado del cobro en `listForContact` y «membresía igual y activa» en la conversión), porque sin ellos la app mostraría «pendiente» un cobro pagado en cuanto T-26 exista, y la nota del 4 dic 2026 lo asignó a T-23. Son unas 15 líneas.
9. **Motivo.** Recomendado: de 1 a 200 caracteres, que no sea solo espacios, con el largo en `src/shared/rules` (`VOID_REASON_MAX_LENGTH`) para que la base y la regla de T-27 no se separen. Alternativa: 500.
10. **Eventos reescritos con REPLACE** (hallazgo del verificador, aprobado el 7 dic 2026). Un trigger `BEFORE INSERT` rechaza un evento con un id que ya existe, porque `REPLACE` borra la fila vieja sin disparar el trigger de borrado. Se prefirió a activar `recursive_triggers`, que cambiaría el comportamiento de todas las tablas.
11. **La fila de `app_state` no se borra** (hallazgo del verificador, aprobado el 7 dic 2026). Un trigger lo impide, así T-24 siempre la encuentra.
12. **Largo del motivo** (hallazgo del verificador, aprobado el 7 dic 2026). Los 200 caracteres se cuentan en caracteres Unicode, como SQLite; T-27 no debe usar `.length` de JavaScript, que cuenta unidades UTF-16 (un emoji vale 2).
13. **Ids de eventos positivos** (hallazgo del verificador, aprobado el 7 dic 2026). `charge_events` exige `id > 0` y el trigger de la decisión 10 solo mira ids positivos, porque en un `BEFORE INSERT` SQLite ve como -1 el id que todavía no asignó; con un evento de id -1 la base habría rechazado todos los eventos siguientes.
14. **Ids explícitos extremos: riesgo aceptado** (hallazgo del verificador, aprobado el 7 dic 2026). Un evento con un id explícito igual al máximo entero de 64 bits deja a `AUTOINCREMENT` sin id siguiente y traba los eventos nuevos; pasa igual en todas las tablas de las migraciones 1 a 3. No se corrige: un tope en el `CHECK` solo mueve el problema y rechazar todo id explícito depende de un comportamiento no documentado de SQLite. La base defiende contra errores plausibles del código, no contra SQL armado a mano, y los repositorios nunca envían ids.

## Riesgos

- Que las columnas de estado y los eventos no coincidan: T-26 y T-27 escriben los dos en una transacción, y su verificador lo prueba; T-34 compara totales calculados a mano.
- `ALTER TABLE ADD COLUMN` con `CHECK` que mira otra columna: SQLite no permite agregar un `CHECK` de tabla con `ALTER`, solo de columna. Si el `CHECK` de la decisión 1 no se puede poner así, el implementador reconstruye `charges` (crear la tabla nueva, copiar, renombrar) dentro de la misma transacción y lo reporta, porque cambia el tamaño del PR.
- Que la migración falle con datos reales: hoy solo hay datos ficticios (D15); se prueba con una base en versión 3 cargada.
