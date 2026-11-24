# Apuntes — T-05: aplicar migraciones versionadas al abrir la base

Fecha: 2026-11-24 · PR [#3](https://github.com/egmorales1103-spec/coachapp/pull/3) · rama `feat/migraciones-al-abrir` · Entrega 0 del plan · ficha en [docs/tareas/T-05-migraciones-al-abrir.md](../tareas/T-05-migraciones-al-abrir.md)

## 1. Qué se construyó

- Un mecanismo que, al abrir la base, aplica en orden las migraciones que todavía no tiene.
- Si algo sale mal (una migración falla, la base es de una versión más nueva o la versión guardada no es válida), la app no abre la ventana: muestra un cuadro de error y se cierra.
- No crea tablas del negocio. La primera tabla real llega con T-07.

## 2. El flujo, paso a paso

1. `main/index.ts` intenta abrir la base con `openDatabase()`.
2. `open.ts` abre el archivo y activa `foreign_keys`.
3. Llama a `runMigrations(db, MIGRATIONS)`, en `migrate.ts`.
4. `runMigrations` revisa que la lista esté numerada 1, 2, 3… sin huecos ni repetidos.
5. Lee `PRAGMA user_version`, que es el número de versión que guarda la base.
6. Si ese número es negativo o no es entero, lanza error y no toca nada.
7. Si es mayor que la última migración, lanza error: la base es de una versión más nueva.
8. Para cada migración que falta, abre una transacción: ejecuta la migración y sube `user_version` en la misma transacción.
9. Si algo falla, la transacción se deshace: los cambios y la versión vuelven a como estaban.
10. Si todo sale bien, `open.ts` activa WAL y devuelve la conexión.
11. Si hubo error, `startup-error.ts` lo convierte en un mensaje para el coach y `index.ts` muestra el cuadro y cierra.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/main/db/migrate.ts` | El corredor. Revisa la numeración, lee la versión, aplica las pendientes en transacciones y lanza `MigrationError` con mensajes en español. |
| `src/main/db/migrations/index.ts` | La lista oficial de migraciones, en orden. Hoy está vacía a propósito. |
| `src/main/db/startup-error.ts` | Traduce un error técnico en un mensaje claro para el coach. No muestra la ruta del archivo: contiene el nombre de usuario de Windows. |
| `src/main/db/open.ts` | Ahora ejecuta las migraciones antes de activar WAL. |
| `src/main/index.ts` | Si la base no se abre, muestra el cuadro de error y cierra la app sin abrir la ventana. |
| `tests/db-migrate.test.ts` | Pruebas de los casos normal, dato inválido y archivo con problemas. |
| `docs/tareas/T-05-migraciones-al-abrir.md` | La ficha de la tarea: objetivo, criterios y verificación. |

## 4. Conceptos nuevos

- **Migración:** un cambio de estructura de la base, numerado (1, 2, 3…). Nunca se edita una migración ya entregada: el cambio va en una nueva. Así todas las copias de la app llegan al mismo estado.
- **`PRAGMA user_version`:** un número entero que SQLite guarda dentro del propio archivo. Indica en qué migración está la base. Como vive dentro del archivo, no hace falta una tabla extra.
- **Transacción:** un bloque de cambios que se guarda entero o no se guarda. Aquí la subida de versión va en la misma transacción que la migración: no puede quedar una migración hecha y la versión sin subir, ni al revés.
- **Migración asíncrona:** una migración que devuelve una promesa (`async`). La transacción no la espera, así que su trabajo quedaría fuera y sin poder deshacerse. Por eso el código la rechaza.
- **Verificador independiente:** otra sesión, sin ver la implementación, intenta romper el código. Encontró dos fallos que las pruebas automáticas no cubrían.
- **Código de error:** SQLite identifica los problemas de archivo con códigos como `SQLITE_BUSY` (archivo ocupado) o `SQLITE_READONLY` (solo lectura). `startup-error.ts` los usa para dar un mensaje útil.

## 5. Por qué se hizo así

- **La versión dentro del archivo:** si la versión estuviera en un archivo aparte, podrían desincronizarse. Dentro del archivo, siempre van juntas.
- **Una transacción por migración:** si la migración 3 falla, las 1 y 2 quedan aplicadas y la base queda en versión 2, consistente. Se reanuda desde ahí la próxima vez.
- **Negarse a abrir una base de versión más nueva:** si una versión vieja de la app la modificara, podría romper estructuras que no conoce. Es más seguro no tocarla.
- **Frenar antes de abrir la ventana:** mostrar la pantalla sobre una base dudosa daría errores confusos. Mejor un mensaje claro.
- **Rechazar la versión negativa:** con `-1`, `slice()` cuenta desde el final y saltaba migraciones sin aviso. Ese fallo lo halló el verificador.

## 6. Qué podría romperse

- **`foreign_keys` activado antes de migrar.** Una migración que reconstruya una tabla (lo que hace SQLite para algunos cambios) puede necesitar desactivarlas. Aparece desde T-10 en adelante.
- **Disco lleno.** No está probado de forma automática. Solo se verificó a mano que el mensaje de archivo bloqueado o de solo lectura es claro.
- **Lista de migraciones mal numerada.** Se detecta al arrancar, pero solo si alguien la edita. La regla de no editar migraciones entregadas se cumple por disciplina, no por código.
- **Ficha larga.** El PR supera los 400 líneas por la ficha y las pruebas, algo que conviene tener presente en las próximas tareas.

## 7. Preguntas de autoevaluación

1. ¿Qué pasa si una migración falla a la mitad, y por qué la versión no cambia?
2. ¿Por qué no se puede usar una migración `async`, aunque funcione en pruebas simples?
3. Si una versión vieja de la app abre una base creada por una versión más nueva, ¿por qué la app se niega a tocarla?

### Respuestas

1. La transacción de esa migración se deshace entera: sus cambios se pierden y `user_version` no se sube. Las migraciones anteriores ya estaban guardadas, así que la base queda en la última versión que se completó. La próxima vez se reanuda desde ahí.
2. La transacción no espera la promesa. Si la migración tiene un paso asíncrono, la versión se sube antes de que termine y, si algo falla después, no hay forma de deshacerlo. Por eso el código la rechaza con un error claro.
3. Porque esa versión no conoce las estructuras nuevas, y modificar la base podría dañarla. La app muestra el mensaje «instalá la versión más reciente» y no toca el archivo.
