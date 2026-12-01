# Apuntes — T-10: migración 2, datos del contacto, historial de etapas y seguimientos

Fecha: 2026-12-01 · rama `feat/migracion-2-contactos` · ficha en [docs/tareas/T-10-migracion-2-datos-historial-seguimientos.md](../tareas/T-10-migracion-2-datos-historial-seguimientos.md)

Aquí solo va lo nuevo. Cómo se aplican las migraciones (transacción, `user_version`) está en [T-05](2026-11-24-T-05-migraciones-al-abrir.md); la copia previa con `VACUUM INTO`, en [T-06](2026-11-26-T-06-copia-previa-a-migrar.md); la primera tabla, en [T-07](2026-12-01-T-07-explicacion-para-merge.md).

## 1. Qué se construyó

- La base ahora puede guardar el teléfono y el origen de cada contacto (Instagram, Facebook, TikTok, WhatsApp, referido, gimnasio u otro).
- Dos tablas nuevas: una para el historial de cambios de etapa y otra para los seguimientos («llamar el jueves»). Por ahora nadie las llena: solo existen y se protegen solas.
- La propia base impide un segundo seguimiento pendiente para la misma persona y impide borrar a alguien que ya tiene historial.

## 2. El flujo: abrir la app con una base que está en versión 1

No hay pantalla nueva; lo que cambia es lo que pasa al abrir el archivo del coach.

1. `openDatabase` abre el archivo y activa `foreign_keys = ON`.
2. `planMigrations` lee `user_version` (1) y ve que falta la migración 2.
3. Como la base ya tenía datos (versión 1 o más), `createPremigrationCopy` guarda `datos.db.desde-v1-AAAA-MM-DD.bak` con `VACUUM INTO` y comprueba que abre.
4. `runMigrations` abre una transacción y ejecuta `addContactDetails.up`, que hace seis cosas en orden:
   1. `ALTER TABLE contacts ADD COLUMN phone`.
   2. `ALTER TABLE contacts ADD COLUMN origin`.
   3. `CREATE TABLE contact_stage_changes` y su índice por contacto.
   4. `CREATE TABLE follow_ups`.
   5. `CREATE UNIQUE INDEX ... WHERE done_on IS NULL`.
   6. Al terminar, sube `user_version` a 2 dentro de la misma transacción.
5. Si cualquier paso falla, SQLite deshace todo: la base queda en versión 1 con los mismos contactos y el mensaje avisa que hay una copia.
6. Los contactos que ya existían conservan nombre, etapa y fecha; `phone` y `origin` quedan vacíos (`NULL`).

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/main/db/migrations/002-contact-details.ts` | La migración 2. Define la lista de orígenes, el máximo del teléfono (20) y de la nota (200), y el SQL de las columnas, tablas e índices. |
| `src/main/db/migrations/index.ts` | Agrega la migración 2 a la lista oficial, después de la 1. |
| `tests/migration-002-contact-details.test.ts` | 41 pruebas: caso normal, la base rechaza datos inválidos y fallas al migrar. |
| `tests/migration-001-contacts.test.ts` | Una prueba decía que la 001 era la «única» migración; ahora dice que es la primera. La migración 001 no se tocó. |
| `docs/tareas/T-10-...md` | La ficha, con el estado «aprobada» y las decisiones de Gabriel. |

## 4. Conceptos nuevos

**`ALTER TABLE ... ADD COLUMN`.** Agrega una columna a una tabla que ya tiene filas. SQLite no puede cambiar ni quitar una columna de forma cómoda: para eso hay que crear la tabla de nuevo y copiar los datos. Agregar al final sí es barato. Las filas viejas reciben `NULL` en la columna nueva. Por eso el `CHECK` de `origin` no molesta a los contactos existentes: `NULL` está permitido.

**Clave foránea.** Una columna que apunta a otra tabla: `contact_id REFERENCES contacts(id)` dice que ese número tiene que ser el `id` de un contacto real. Sin esto se podría guardar un seguimiento «huérfano» de un contacto que no existe. Con la clave foránea, la base lo rechaza.

**`ON DELETE RESTRICT`.** Dice qué pasa si alguien intenta borrar el contacto al que apuntan otras filas. `RESTRICT` significa «no te dejo». La alternativa, `CASCADE`, borraría también el historial sin avisar. Aquí no se borra nada: lo equivocado se anula, no se elimina (regla del proyecto). Borrar los datos de una persona será la tarea T-48.

**Índice único parcial.** Un índice único impide valores repetidos en una columna. «Parcial» significa que solo cuenta las filas que cumplen una condición. Aquí: `UNIQUE (contact_id) WHERE done_on IS NULL`. Solo se comparan los seguimientos pendientes (los que no tienen fecha de hecho). Un contacto puede tener cien seguimientos hechos y uno pendiente, pero no dos pendientes. La regla «uno próximo a la vez» queda garantizada por la base y no depende de que el código se acuerde de revisarla.

**`CHECK` con `IS NULL OR ...`.** En `due_on` y `done_on`, vacío es válido. Si el `CHECK` solo dijera «tiene que ser una fecha real», rechazaría el `NULL` (en SQL, comparar contra `NULL` no da verdadero). Por eso cada condición empieza con `due_on IS NULL OR ...`.

**Afinidad de columna.** Una columna `TEXT` convierte a texto un número que le llegue: guardar el entero `123456` en `phone` lo deja como `'123456'`. El `typeof(...) = 'text'` solo frena los binarios. El verificador lo encontró y es inofensivo, porque la pantalla y el canal ya validan antes.

## 5. Por qué se hizo así y no de otra forma

- **Restricciones en la base y no solo en el código.** Las reglas de los canales (T-11, T-14) pueden tener un error o saltarse; la base es la última barrera y se prueba una vez.
- **Lista cerrada de orígenes con `CHECK`.** Evita «instagram», «Instagram» e «IG» como tres orígenes distintos. El costo: agregar un origen después obliga a reconstruir la tabla. Por eso Gabriel eligió la lista (con TikTok) antes de programar.
- **«Otro» sin texto libre y sin notas en el contacto.** D22 dice «ningún dato más», y D18 deja los datos de salud sin resolver hasta tener criterio de un abogado. La única nota es la del seguimiento, de 200 caracteres como máximo.
- **Sin historial para los contactos que ya existen.** Su etapa de partida es `lead` y su fecha es `created_on`. Inventar filas de historial sería inventar datos.
- **Teléfono de 1 a 20 caracteres.** Es una suposición de seguridad, porque la normalización real llega en T-11. Si T-11 necesita más, habrá que reconstruir la tabla.
- **La migración 001 no se edita.** Una migración entregada es historia: otros archivos de datos ya pasaron por ella.

## 6. Qué podría romperse

- **Apertura sin `openDatabase`.** Si algún día algo abre el archivo por otro camino, `foreign_keys` queda apagado y la base acepta seguimientos de contactos inexistentes. Por eso `open.ts` es el único lugar que abre la base.
- **Teléfono más largo que 20.** Si T-11 acepta extensiones o formatos largos, el `CHECK` rechazará guardados válidos.
- **Cambiar la lista de orígenes.** Exige una migración 3 que reconstruya `contacts`.
- **Reglas que la base no cubre.** Una nota de solo espacios pasa; `lead -> lead` en el historial pasa; una fecha límite anterior a la de creación pasa. Son reglas de T-13 y T-14.
- **Archivo bloqueado.** Si otro programa tiene el archivo bloqueado, la copia previa sí se hace (leer no se bloquea) y falla la migración. La base queda en versión 1; la copia sobra pero es válida.

## 7. Tres preguntas de autoevaluación

1. Un contacto tiene un seguimiento pendiente y alguien intenta insertar otro pendiente para el mismo contacto. ¿Qué lo rechaza y por qué un tercero hecho sí entra?
2. ¿Por qué el `CHECK` de `origin` no hizo fallar a los contactos que ya existían cuando se agregó la columna?
3. Con `foreign_keys` apagado, ¿qué pasaría al insertar un seguimiento para el contacto 999 que no existe? ¿Dónde se asegura que esté encendido?

### Respuestas

1. El índice único parcial `follow_ups_one_pending_per_contact` (`UNIQUE (contact_id) WHERE done_on IS NULL`). Solo cuenta las filas con `done_on` vacío; un seguimiento hecho tiene fecha, así que queda fuera del índice y no choca con el pendiente.
2. Porque las filas viejas reciben `NULL` en la columna nueva y el `CHECK` es `origin IS NULL OR origin IN (...)`: `NULL` está permitido.
3. SQLite lo guardaría sin quejarse, y quedaría un seguimiento huérfano. Se asegura en `openDatabase` (`src/main/db/open.ts`), con `PRAGMA foreign_keys = ON` en cada conexión; por eso es el único lugar que abre la base.
