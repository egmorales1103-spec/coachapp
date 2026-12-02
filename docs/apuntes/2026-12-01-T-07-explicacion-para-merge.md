# T-07 explicado: migración 1, contacto mínimo

Fecha: 2026-12-01 · PR [#7](https://github.com/egmorales1103-spec/coachapp/pull/7) · rama `feat/migracion-1-contactos` · ficha en [docs/tareas/T-07-migracion-1-contacto-minimo.md](../tareas/T-07-migracion-1-contacto-minimo.md) · lista de revisión en [docs/tareas/T-07-revision-migracion.md](../tareas/T-07-revision-migracion.md)

El PR #7 está listo técnicamente: CI en verde y sin conflictos. Lo que falta antes del merge es de Gabriel: revisar la migración (no se edita después) y explicar el cambio.

| Dato | Valor |
| --- | --- |
| PR | #7 feat: migración 1, contacto mínimo (T-07) |
| Estado | Abierto, mergeable, check `verificar` en verde. |
| Tamaño | 6 archivos, 385 líneas añadidas y 1 quitada (límite: 400). |
| Pruebas | 128 de 128 en local, en 6 archivos de prueba. T-07 agrega dos de ellos; el resto son de T-05, T-06 y T-16. |
| Prueba manual | Hecha el 30 nov: base nueva en `user_version = 1`, tabla `contacts` con 4 columnas, 0 filas, sin copia previa. |
| Relacionado | PR #8 (excluir `.claude` del lint) permite que `npm run verificar` completo corra en local. |

## 1. Qué se construyó

Se creó la primera tabla real del negocio: un **contacto** con nombre y etapa. Todo contacto nace como `lead`. La regla «sin nombre no se guarda» ahora la hace cumplir la propia base de datos, no solo la pantalla. Es la base de T-08 (canales) y T-09 (pantalla).

## 2. El flujo

Todavía no hay pantalla ni canal, así que lo que pasa es al abrir la app:

1. La app llama a `openDatabase` (T-05) con la lista `MIGRATIONS`.
2. El corredor lee `user_version` de la base. En una base nueva es 0.
3. Como hay una migración de versión 1 pendiente, la ejecuta dentro de una transacción: crea `contacts` y sube `user_version` a 1. Si algo falla, todo se deshace y la base queda en 0.
4. En una base nueva no se hace copia previa (T-06): no hay nada que proteger. La copia solo aparece al migrar una base que ya tiene versión.
5. Más adelante, T-08 llamará a `validateContactName` y luego hará el `INSERT`. Si alguien se salta la regla, la base igual rechaza los casos listados.

## 3. Archivos tocados

| Archivo | Qué hace |
| --- | --- |
| `src/main/db/migrations/001-contacts.ts` | La migración 1: crea `contacts` con sus restricciones. |
| `src/main/db/migrations/index.ts` | Registra la migración: `MIGRATIONS = [createContacts]`. Solo cambia el import y esa línea. |
| `src/shared/rules/contact.ts` | Regla pura `validateContactName`, el máximo de 100 y la lista de etapas. |
| `src/shared/rules/index.ts` | Una línea de export. |
| `tests/migration-001-contacts.test.ts` | Pruebas de la tabla contra una base temporal. |
| `tests/rules-contact.test.ts` | Pruebas de la regla pura. |

## 4. Conceptos nuevos

- **`CHECK`:** una condición que la base evalúa en cada `INSERT` o `UPDATE`. Si no se cumple, rechaza la fila con `SQLITE_CONSTRAINT`. Es lo que impide guardar un nombre vacío aunque el código de la app se equivoque.
- **`DEFAULT`:** el valor que se guarda cuando el `INSERT` no lo trae. Aquí, `stage` queda en `lead`.
- **`NOT NULL`:** la columna no acepta «sin dato». Un `CHECK` que da `NULL` **pasa** (no falla), por eso en `created_on` se usa `IS` y no `=`.
- **Por qué la regla vive también en la base:** la regla pura da mensajes claros; la base es la última defensa. Si un día alguien inserta sin pasar por la regla, la base lo frena igual, aunque con un mensaje genérico.
- **`AUTOINCREMENT`:** los ids nunca se reutilizan, ni siquiera de contactos borrados. Importa porque cobros e historial apuntarán a ellos.
- **`trim()` y los invisibles:** `trim()` de SQLite solo quita el espacio normal. Un nombre hecho de espacios de ancho cero parecería vacío y pasaría. Por eso la migración recorta con una lista fija de 49 caracteres.
- **`user_version`:** un número guardado dentro del archivo de la base que dice en qué migración va. El corredor lo usa para saber qué falta aplicar.

## 5. Por qué así y no de otra forma

- **Seis etapas en el `CHECK` desde ya.** En SQLite cambiar un `CHECK` obliga a reconstruir la tabla. Así T-13 (mover de etapa) no necesita otra migración.
- **`created_on` lo pasa quien inserta.** El dashboard cuenta «leads nuevos del mes». `CURRENT_DATE` de SQLite usa UTC y a las 11 p. m. en Costa Rica ya sería «mañana». Lleva `CHECK` de formato y de fecha real. *La fecha no estaba en el plan; es una suposición aprobada.*
- **Máximo de 100 caracteres.** *Tampoco estaba en el plan; es una suposición aprobada.*
- **Columnas en inglés, valores de etapa en español sin tildes**, como pide la convención de código.
- **Lista de invisibles fija, no generada desde el código compartido.** Una migración entregada no se edita; si la regla cambiara, la migración cambiaría con ella.
- **Sin `STRICT`, sin índices, sin `UNIQUE` en nombre.** No se comprobó la versión de SQLite para `STRICT`; no hay consultas todavía; los nombres repetidos están permitidos (el aviso es por teléfono, en T-11).
- **Sin comentarios en el código**, por la regla del 30 nov 2026. La intención va en nombres claros, pruebas y este resumen.

## 6. Qué podría romperse

1. **Un error en la migración no se corrige editándola.** Una vez integrada, se arregla con la migración 2 y reconstrucción de tabla. Por eso la revisión humana va antes del merge.
2. **T-08 puede olvidarse de llamar a `validateContactName`.** La base frena los casos de la lista, pero con un mensaje genérico, y deja pasar un número JS como nombre (se guarda como texto).
3. **Brechas conocidas de la base:** invisibles raros fuera de la lista (U+034F, U+FE0F, entre otros). La regla pura sí los cubre.
4. **Dos listas a mano:** los caracteres de SQL y la clase de la regla deben mantenerse alineados. Así se escapó U+FFA0, ya corregido.
5. **No probado:** disco lleno (no se puede simular de forma portable en Windows). Lo cubren la prueba de falla a mitad y la de archivo bloqueado.

## 7. Tres preguntas de autoevaluación

1. ¿Por qué `created_on` usa `date(created_on) IS created_on` y no `=`?
2. Si T-08 inserta un nombre de solo espacios de ancho cero sin llamar a `validateContactName`, ¿qué pasa y qué mensaje ve el usuario?
3. ¿Por qué se incluyen las seis etapas en el `CHECK` si hoy solo se usa `lead`?

### Respuestas

1. Porque `date()` devuelve `NULL` en una fecha imposible, y un `CHECK` que da `NULL` **no falla**. Con `=`, `'2027-13-45'` pasaría. Con `IS`, `NULL IS '2027-13-45'` es falso y la fila se rechaza.
2. La base lo rechaza con `SQLITE_CONSTRAINT`, porque el `trim` con la lista fija lo deja vacío. El mensaje es genérico, no el claro de la regla pura. Por eso T-08 debe llamar siempre a la regla antes.
3. Porque en SQLite cambiar un `CHECK` obliga a reconstruir la tabla. Con las seis desde ya, T-13 puede mover de etapa sin otra migración.

## Revisión contra los criterios de la ficha

| Criterio | Cumple | Evidencia |
| --- | --- | --- |
| Base nueva en `user_version = 1` con `contacts` | Sí | Prueba automática y prueba manual del 30 nov. |
| `INSERT` sin etapa guarda `lead` | Sí | Prueba automática. |
| Abrir dos veces no repite ni cambia nada | Sí | Prueba automática. |
| `validateContactName('  Ana  ')` da `ok` con `'Ana'` | Sí | Prueba de la regla. |
| Nombre `NULL`, vacío o solo espacios rechazado por la base | Sí | Pruebas de rechazo; también invisibles y NUL embebido. |
| Etapa fuera de la lista rechazada | Sí | Pruebas con `Lead`, `LEAD`, `otra`, vacío y `NULL`. |
| Falla a mitad: todo se deshace, versión 0 | Sí | Prueba con la migración real. |
| Base en versión 1 con lista vacía se frena | Sí | Prueba: `newer-database`, sin tocarla. |
| Verificador independiente | Sí | Aprobado con observaciones; los dos huecos reales están cerrados. |
| Sin comentarios en el código | Sí | Revisado por el verificador. |
| `npm run verificar` con salida real en el PR | A medias | CI `verificar` en verde; la salida completa local depende de integrar el PR #8. |
| Revisión humana de la migración | **Pendiente** | Lista en `docs/tareas/T-07-revision-migracion.md`. |

## Decisiones antes del merge

- [ ] **Revisar la migración** con la lista de revisión y firmar la decisión al final de ese archivo.
- [ ] **Rango de años de `created_on`.** Hoy se acepta cualquier fecha real. ¿Se limita (por ejemplo 2000 a 2100, como `date.ts`)? Después del merge solo se cambia con la migración 2.
- [ ] **Orden de los PR.** ¿Se integra primero el #8 (lint) para que el #7 pueda adjuntar `npm run verificar` completo?

## Guion para explicarlo antes del merge

1. Este PR crea la primera tabla del negocio: el contacto, con nombre y etapa. Todavía no hay pantalla que lo use.
2. La regla «sin nombre no se guarda» no vive solo en la interfaz: la base de datos la hace cumplir con `CHECK`, así ningún error de código puede guardar un contacto vacío.
3. Un contacto nace como `lead`. Las seis etapas ya están permitidas para que T-13 no necesite otra migración.
4. La fecha de creación la pasa quien inserta, no la base, para que la zona horaria no corra el día.
5. Hay una regla pura aparte, `validateContactName`, que da mensajes claros y recorta espacios e invisibles. La base es la red de seguridad.
6. Si la migración falla a mitad, todo se deshace y la base queda como estaba. En una base nueva no se hace copia previa.
7. Riesgo a vigilar: T-08 debe llamar siempre a `validateContactName` antes de insertar. Y la migración, una vez integrada, no se edita.
