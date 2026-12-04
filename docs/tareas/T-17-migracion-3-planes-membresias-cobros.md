# Ficha de tarea — T-17: migración 3, planes, membresías y cobros

Estado: **aprobada (3 dic 2026): esquema y decisiones 1 a 8 como se propusieron; opción A para texto en columnas enteras (decisión 9); hallazgos del verificador resueltos el 4 dic 2026 (decisiones 10 a 12)** · CRM: CD-T-17 en `docs/plan_crm.json` · Entrega 1 · Tamaño M (una sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (migración y dinero) · **Aprobación previa: sí** (crear o correr migraciones)

## Objetivo

Agregar a la base las tres tablas del dinero: **planes** (D24), **membresías** con el precio con que se crearon (D7, D25, D26) y **cobros**, con la garantía de la ficha: **un solo cobro por membresía y periodo, garantizado por la base de datos** (flujo «Generar cobros»). Solo esquema y restricciones; las reglas y canales llegan en T-18, T-19 y T-24.

## Depende de

- T-10 integrada (migración 2) y T-16 integrada (reglas de dinero y calendario).
- D24, D25 y D26: aprobadas.
- **Antes de programar, Gabriel aprueba el esquema y las decisiones de abajo.**
- Las migraciones van de a una: ninguna otra en curso. Le siguen T-18 (planes) y, después de T-23, la generación de cobros (T-24).

## Punto de entrada

- `src/main/db/migrations/index.ts`: agregar la migración con `version: 3`, en `src/main/db/migrations/003-plans-memberships-charges.ts`.
- Las migraciones 1 y 2 **no se editan**.
- Listas y límites (monedas, días) se toman de `src/shared/rules` (`ACCEPTED_CURRENCIES`), como la migración 2 toma `CONTACT_STAGES`, para que la base y las reglas no se separen.
- Pruebas: `tests/migration-003-plans-memberships-charges.test.ts`, con una base en versión 2 que ya tenga contactos, historial y seguimientos.

## Esquema propuesto

```
plans
  id              INTEGER PK
  name            TEXT NOT NULL, 1..60 caracteres, único sin distinguir mayúsculas (decisión 1)
  price_cents     INTEGER NOT NULL, entero > 0
  currency        TEXT NOT NULL, IN ('CRC')
  created_on      TEXT NOT NULL, AAAA-MM-DD
  deactivated_on  TEXT NULL, AAAA-MM-DD (decisión 2)

memberships
  id              INTEGER PK
  contact_id      INTEGER NOT NULL → contacts(id) ON DELETE RESTRICT
  plan_id         INTEGER NOT NULL → plans(id) ON DELETE RESTRICT
  start_on        TEXT NOT NULL, AAAA-MM-DD
  day_of_month    INTEGER NOT NULL, 1..31
  price_cents     INTEGER NOT NULL, entero > 0   (copia del plan al crear, D7)
  currency        TEXT NOT NULL, IN ('CRC')
  created_on      TEXT NOT NULL, AAAA-MM-DD

charges
  id              INTEGER PK
  membership_id   INTEGER NOT NULL → memberships(id) ON DELETE RESTRICT
  period          TEXT NOT NULL, AAAA-MM con mes 01..12
  due_on          TEXT NOT NULL, AAAA-MM-DD
  amount_cents    INTEGER NOT NULL, entero > 0   (decisión 4)
  currency        TEXT NOT NULL, IN ('CRC')
  created_on      TEXT NOT NULL, AAAA-MM-DD
  UNIQUE (membership_id, period)
```

Índices: `memberships(contact_id)` y `charges(due_on)` para las listas de cobros y el dashboard.

## Alcance

Entra:
- Las tres tablas, con `CHECK` de tipo (`typeof`), rango y formato de fecha iguales a los de la migración 2.
- `UNIQUE (membership_id, period)`: abrir dos veces el mismo día no puede duplicar un cobro aunque el código se equivoque (criterio de éxito 2).
- Claves foráneas con `ON DELETE RESTRICT`: no se borra un plan, una membresía o un contacto que tenga algo colgando (D11, D24).
- Prueba de que los datos de la versión 2 sobreviven y de que se genera la copia previa (T-06).

No entra:
- Pagos, anulaciones y cierre de membresía: migración 4 (T-23). Por eso los cobros no llevan todavía fecha de pago ni anulación.
- Crear o editar planes (T-18), convertir a cliente (T-19), generar cobros (T-24), editar el día (T-30).
- Descuentos (D24: sin descuentos en el MVP).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen.

Caso normal
- Base en versión 2 con contactos, historial y seguimientos queda en versión 3 con todo intacto.
- Se genera la copia previa (T-06) con la versión 2 antes de migrar.
- Se puede insertar un plan, una membresía de un contacto con ese plan y su cobro de un periodo.
- Una membresía del día 31 acepta un cobro con `due_on` 2027-02-28 (la base no recalcula; guarda lo que dio T-16).

Dato inválido o faltante
- Un segundo cobro de la misma membresía y periodo: rechazado.
- Precio, monto o día 0, negativo, con decimales (`1500.5`), vacío o texto que no es un entero (`'abc'`, `'1500.5'`): rechazado. Texto que es un entero (`'1500'`) se guarda como el entero 1500 (decisión 9).
- Moneda fuera de la lista o vacía: rechazada.
- `day_of_month` 0 o 32; periodo `2027-13` o `2027-1`; fecha inexistente (`2027-02-30`): rechazados.
- Plan sin nombre, con nombre de más de 60 caracteres o repetido (decisión 1): rechazado.
- Membresía de un contacto o plan que no existe, o cobro de una membresía que no existe: rechazado por la clave foránea.
- Borrar un plan con membresías, una membresía con cobros o un contacto con membresía: rechazado.

Servicio externo caído
- Falla a la mitad (simulada después de crear la primera tabla): la base queda en versión 2, sin tablas nuevas, y la copia previa abre con los mismos datos.
- Disco lleno al copiar: no se migra (T-06 ya lo garantiza; se prueba con esta migración real).

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio.
- Verificador independiente: recibe solo la ficha. Intenta duplicar un cobro, meter montos con decimales o texto que no es un entero, borrar un plan usado y romper la migración a la mitad.
- Prueba manual: `npm run dev` sobre la base de desarrollo; ver la copia previa y `user_version = 3`.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas, rama `feat/migracion-3-cobros`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte con los conceptos nuevos (restricción `UNIQUE` compuesta, copiar el precio en vez de referenciarlo, `typeof` para dinero entero).

## Decisiones de diseño (aprobadas por Gabriel el 3 dic 2026, tal como se recomendaron)

1. **Nombre del plan único.** Recomendado: sí, sin distinguir mayúsculas («Mensual» y «mensual» chocan), con largo máximo 60. Así el coach no confunde dos planes iguales al convertir. Un plan desactivado sigue ocupando su nombre; si se quiere reusar, se reactiva (T-18).
2. **Plan activo o desactivado (D24).** Recomendado: `deactivated_on` con fecha (vacío = activo), en lugar de un 0/1. Guarda cuándo se desactivó sin costo extra.
3. **Precio de la membresía copiado del plan (D7).** Recomendado: sí, `price_cents` y `currency` en la membresía. Si el coach cambia el precio del plan, las membresías existentes no cambian.
4. **Monto en el cobro.** Recomendado: guardarlo también (copia del de la membresía). Hoy D7 hace que coincidan siempre, pero el cobro queda como un registro cerrado: lo que se cobró no depende de leer otra tabla, y el dashboard (T-35) suma una sola tabla.
5. **«Membresía igual» activa (D25, flujo «Convertir a cliente»).** No hay forma de saber si una membresía está activa hasta que exista el cierre (T-23). Recomendado: en T-17 **no** poner un índice único; T-19 lo revisa dentro de su transacción, y T-23 agrega `closed_on` y un índice único parcial `(contact_id, plan_id) WHERE closed_on IS NULL`, igual que «un seguimiento pendiente» en la migración 2. Alternativa: adelantar `closed_on` a esta migración.
6. **Moneda.** Hoy solo `CRC` (T-16). La lista sale de `ACCEPTED_CURRENCIES`; agregar USD después obliga a reconstruir las tablas para cambiar el `CHECK`. Recomendado: solo CRC, como decidiste en T-16.
7. **Última fecha en que se abrió la app (D20, reloj retrocedido).** T-24 la necesita para no generar cobros si el reloj retrocedió, y el plan solo tiene migraciones en T-17 y T-23. Recomendado: **dejarla para T-23**, que es la migración que precede a T-24, en una tabla de una fila `app_state(last_seen_on)`. Alternativa: crearla ya.
8. **`created_on` en las tres tablas.** Recomendado: sí, con la fecha local (D20). El dashboard (T-35) puede necesitar «membresías nuevas del mes».

9. **Texto en columnas enteras (agregada el 3 dic 2026, opción A).** Se mantiene `INTEGER`. SQLite convierte `'1500'` en 1500 antes de revisar el `CHECK`; no se puede rechazar sin quitar el tipo, lo que obligaría a pasar cada monto como `BigInt` (opción B, descartada). El valor guardado sigue siendo un entero correcto, y el texto lo frena la validación del proceso principal.

10. **Nombre repetido con tildes o eñes (hallazgo del verificador, 4 dic 2026).** `COLLATE NOCASE` solo pliega letras ASCII: «Básico» y «BÁSICO» entran como dos planes. Se acepta en la base; T-18 rechaza el duplicado en el proceso principal comparando el nombre normalizado (minúsculas en español y sin espacios sobrantes). Hay un solo usuario, así que no hay carrera. Si hiciera falta, una columna normalizada se agrega luego sin reconstruir la tabla.
11. **Nombre del plan con invisibles o NUL (hallazgo del verificador, 4 dic 2026).** El nombre del plan lleva las mismas restricciones que el nombre del contacto en la migración 1: rechaza el carácter NUL y los nombres que solo tienen espacios o caracteres invisibles. Recortar los espacios de los extremos es de T-18, como en los contactos.
12. **Tope de montos (hallazgo del verificador, 4 dic 2026).** Precio y monto tienen como máximo `Number.MAX_SAFE_INTEGER`, el mismo límite que exige `parseMoney` (T-16), para que todo lo guardado se lea en JavaScript sin perder precisión. Los límites (60 del nombre, 31 del día y el tope de montos) se exportan desde `src/shared/rules` y la migración los importa.

## Riesgos

- Un `CHECK` mal puesto en dinero solo se corrige reconstruyendo la tabla en otra migración. Por eso las pruebas cubren decimal, texto y cero en cada columna de monto.
- Una columna `INTEGER` convierte `'1500'` y `1500.0` en el entero 1500 antes del `CHECK`, así que la base los acepta como 1500 (hallazgo del implementador, comprobado). Lo que no es un entero exacto (`1500.5`, `'abc'`) se rechaza. Rechazar el texto en sí es trabajo de `parseMoney` en el proceso principal.
- Que T-24 genere los cobros sin pasar los periodos que ya existen: la restricción `UNIQUE` lo frena con un error en vez de duplicar, y T-24 debe tratar ese error. **T-24 nunca usa `INSERT OR REPLACE`:** el verificador comprobó que no duplica pero pisa el cobro existente (le cambia el monto y el id). Usar `INSERT` simple o `INSERT OR IGNORE`.
- La conversión de la decisión 9 también acepta `' 1500 '`, `'1500.0'` y `'1e3'` (que se guarda como 1000). Por eso `parseMoney` en el proceso principal es obligatorio antes de guardar.
