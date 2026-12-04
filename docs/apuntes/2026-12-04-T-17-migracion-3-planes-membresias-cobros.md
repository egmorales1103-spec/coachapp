# Apuntes — T-17: migración 3, planes, membresías y cobros

Fecha: 2026-12-04 · PR #38 · ficha en [docs/tareas/T-17-migracion-3-planes-membresias-cobros.md](../tareas/T-17-migracion-3-planes-membresias-cobros.md)

Aquí solo va lo nuevo. Cómo se aplica una migración y la copia previa están en [T-05](2026-11-24-T-05-migraciones-al-abrir.md) y [T-06](2026-11-26-T-06-copia-previa-a-migrar.md). Claves foráneas, `ON DELETE RESTRICT`, índice único parcial y afinidad de una columna `TEXT` están en [T-10](2026-12-01-T-10-migracion-2-contacto.md). Céntimos, periodos y fecha límite, en [T-16](2026-11-26-T-16-reglas-dinero-calendario.md).

## 1. Qué se construyó

- La base ahora tiene dónde guardar los **planes** del coach, las **membresías** de cada cliente y los **cobros** de cada mes.
- La base misma impide dos cobros de la misma membresía en el mismo mes, aunque el programa se equivoque. Es el criterio de éxito 2 («abrir dos veces el mismo día no duplica ningún cobro»).
- Todavía nadie llena estas tablas. Crear planes es T-18; convertir a cliente, T-19; generar cobros, T-24. Pagos y anulaciones llegan con la migración 4 (T-23).

## 2. El flujo: abrir la app con una base en versión 2

No hay pantalla nueva. Lo que cambia es lo que pasa al abrir el archivo:

1. `openDatabase` ve que la base está en versión 2 y que falta la migración 3.
2. Antes de tocar nada, guarda la copia `datos.db.desde-v2-AAAA-MM-DD.bak` y comprueba que abre.
3. Dentro de una transacción, `addPlansMembershipsCharges.up` crea `plans`, `memberships` y su índice por contacto, y después `charges` y su índice por fecha límite.
4. Sube `user_version` a 3 en la misma transacción.
5. Si algo falla a la mitad, SQLite deshace todo: la base queda en versión 2, sin tablas nuevas, y el mensaje avisa que hay copia.

En la prueba manual del 4 dic, la base de desarrollo pasó a versión 3 con sus 5 contactos. La copia quedó en versión 2 con los mismos 5 contactos.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/main/db/migrations/003-plans-memberships-charges.ts` | La migración 3: el SQL de las tres tablas, sus `CHECK`, la restricción única y los dos índices |
| `src/main/db/migrations/index.ts` | Agrega la migración 3 a la lista oficial |
| `src/shared/rules/plan.ts` (nuevo) | `PLAN_NAME_MAX_LENGTH = 60` |
| `src/shared/rules/money.ts` | `MAX_AMOUNT_CENTS`, el tope de montos |
| `src/shared/rules/membership.ts` | `MEMBERSHIP_DAY_MAX = 31`, que también usa `validateMembership` |
| `src/shared/rules/index.ts` | Exporta `plan.ts` |
| `tests/migration-003-plans-memberships-charges.test.ts` | 95 casos: normal, datos inválidos, borrados, falla a la mitad y disco lleno |
| `tests/migration-002-contact-details.test.ts` | Tres pruebas que esperaban «la última versión es 2» ahora corren solo las migraciones 1 y 2 |
| `docs/tareas/T-17-...md` | La ficha, con las decisiones 1 a 12 |

## 4. Conceptos nuevos

**Restricción `UNIQUE` compuesta.** `UNIQUE (membership_id, period)` no prohíbe repetir `membership_id`, ni repetir `period`. Prohíbe repetir **la pareja**. La membresía 1 puede tener cobros de enero y febrero, y la membresía 2 puede tener su cobro de enero, pero la membresía 1 no puede tener dos de enero. Es la misma idea que un índice único, sobre dos columnas a la vez.

**Copiar un valor en vez de apuntarlo («foto»).** La membresía guarda su propio `price_cents` en lugar de leer el precio del plan cada vez. Si el coach sube el plan de ₡25 000 a ₡30 000, las membresías ya creadas siguen en ₡25 000 (D7). El cobro también copia su monto: lo que se cobró queda escrito en el cobro y no depende de otra tabla. Normalmente se evita repetir datos, pero cuando el dato es un **registro de algo que ya pasó**, la copia es lo correcto.

**Afinidad de una columna `INTEGER`.** En T-10 viste que una columna `TEXT` convierte números en texto. Una `INTEGER` hace lo contrario: si le llega el texto `'1500'`, o el decimal `1500.0`, lo guarda como el entero 1500 **antes** de revisar el `CHECK`. Por eso `CHECK (typeof(price_cents) = 'integer')` no puede rechazar `'1500'`. Sí rechaza `1500.5` y `'abc'`, porque no son enteros exactos. Ojo: `'1e3'` se guarda como **1000**. Por eso `parseMoney` en el proceso principal es obligatorio antes de guardar (decisión 9).

**`COLLATE NOCASE` solo entiende letras sin tilde.** Hace que «Mensual» y «MENSUAL» choquen en la restricción única. Pero SQLite solo pasa a minúsculas las letras del inglés (A–Z): «Básico» y «BÁSICO» son distintos para la base. Esa regla la hará cumplir T-18 en el proceso principal (decisión 10).

**Tope de montos con `MAX_SAFE_INTEGER`.** SQLite guarda enteros de hasta 2⁶³−1, pero JavaScript solo representa exactos los enteros hasta 2⁵³−1 (`Number.MAX_SAFE_INTEGER`, unos 90 billones de colones en céntimos). Un número más grande se leería redondeado. El `CHECK (... BETWEEN 1 AND 9007199254740991)` garantiza que todo lo guardado se lee igual (decisión 12).

**`INSERT OR REPLACE` no es lo mismo que «no duplicar».** Si un `INSERT` choca con la restricción única, `OR REPLACE` borra la fila vieja y pone la nueva. No hay duplicado, pero el cobro original desaparece y su monto cambia. Para generar cobros, T-24 usa `INSERT` simple (y trata el error) o `INSERT OR IGNORE`, que deja la fila vieja intacta.

**Simular una falla con `vi.spyOn`.** La prueba de «falla a la mitad» envuelve el método `exec` de la base y lanza un error cuando el SQL empieza con `CREATE TABLE memberships`. Así se prueba **la migración real**, que ya creó `plans`, y se comprueba que la transacción también deshace esa tabla.

## 5. Por qué se hizo así y no de otra forma

- **El duplicado lo frena la base, no solo el código.** T-24 va a generar cobros de varios meses de una vez. Si tiene un error, la restricción lo convierte en un error visible en lugar de un cobro doble, que sería plata de más.
- **`INTEGER` y no columnas sin tipo (decisión 9, opción B descartada).** Sin tipo, la base rechazaría `'1500'`, pero `better-sqlite3` manda todo número de JavaScript como decimal, y cada guardado tendría que usar `BigInt`. Mucha complicación para un caso que el proceso principal ya frena.
- **«Membresía igual activa» todavía no está en la base (decisión 5).** No hay forma de saber si una membresía está activa hasta que exista el cierre (T-23). Ahí se agrega `closed_on` y un índice único parcial, como el de «un seguimiento pendiente» de T-10.
- **Desactivar con fecha (`deactivated_on`) y no con 0/1.** Cuesta lo mismo y guarda cuándo pasó (D24: un plan usado no se borra).
- **Los límites viven en `src/shared/rules`.** La base y la validación usan el mismo 60, el mismo 31 y el mismo tope. Así no pueden separarse.
- **La lista de caracteres invisibles se copió de la migración 1.** Compartirla obligaba a editar la 001, y una migración entregada no se edita.

## 6. Qué podría romperse

- **Si la lista de invisibles cambia,** hay que cambiarla en la 001 y en la 003, porque son copias.
- **Agregar USD u otra moneda** exige reconstruir las tres tablas para cambiar el `CHECK`.
- **Nombres con tildes:** hasta que T-18 compare los nombres normalizados, la base acepta «Básico» y «BÁSICO».
- **Lo que la base no revisa:** que el cobro tenga la misma moneda o monto que su membresía, o que `due_on` caiga dentro de su `period`. Lo garantiza T-24 usando `generateCharges` de T-16.
- **El mensaje de `validateMembership`** dice «entre 1 y 31» escrito a mano. Si cambia `MEMBERSHIP_DAY_MAX`, el texto queda viejo (se corrige en T-18).
- **Abrir la base por otro camino que `openDatabase`** apaga las claves foráneas y permite membresías de contactos que no existen (ya anotado en T-10).

## 7. Tres preguntas de autoevaluación

1. La membresía 4 ya tiene un cobro del periodo `2027-03`. ¿Qué pasa si T-24 intenta insertar otro de `2027-03` para la membresía 4? ¿Y uno de `2027-03` para la membresía 5?
2. El coach cambia el precio del plan «Mensual» de 2 500 000 a 3 000 000 céntimos. ¿Qué precio tendrán los cobros del mes siguiente de una membresía creada antes del cambio, y por qué?
3. Un canal con un error manda `'1500'` (texto) como precio. ¿La base lo rechaza? ¿Qué capa debería frenarlo y por qué no basta con la base?

### Respuestas

1. El primero se rechaza: la pareja (4, `2027-03`) ya existe y `UNIQUE (membership_id, period)` lo frena con un error. El segundo entra, porque la pareja (5, `2027-03`) es distinta.
2. 2 500 000. La membresía copió el precio al crearse (D7) y T-24 genera cada cobro con el precio de la membresía, no con el del plan.
3. No: la columna `INTEGER` lo convierte en el entero 1500 antes del `CHECK`. Lo frena `parseMoney` en el proceso principal, que exige un número entero. La base no basta porque también convertiría `'1e3'` en 1000 sin avisar.
