# Ficha de tarea — T-57: `busy_timeout` corto al abrir la base

Estado: **aprobada (2 dic 2026)** · CRM: **sin clave** (*suposición pendiente: T-57 no figura en `docs/plan_crm.json`; falta cargarla*) · Entrega 1 · Tamaño S (media sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (cambia cómo responde la app ante un archivo bloqueado)

## Objetivo

Que, cuando otro programa tiene tomado el archivo de datos, el coach vea **enseguida** el mensaje de error que ya existe, en vez de que la app quede congelada unos 5 s. Hoy better-sqlite3 abre la base con `timeout` de 5000 ms por defecto y, como el proceso principal es síncrono, la ventana no responde mientras espera (hallazgo del verificador de T-14).

## Depende de

- T-05 integrada (`openDatabase` en `src/main/db/open.ts`). Ya está en `main`.
- T-06 (copia previa con `VACUUM INTO`, ADR 0002): no cambia, pero el timeout también la alcanza (ver «Al arrancar»).
- No toca `src/shared/ipc.ts`: puede ir en paralelo con T-12c. Comparte archivos de prueba con T-13 y T-14 (ya integradas).
- Decisiones 1 a 5 de esta ficha: aprobadas por Gabriel el 2 dic 2026.

## Punto de entrada

- `src/main/db/open.ts`: la línea `new Database(filePath)` pasa a `new Database(filePath, { timeout: DATABASE_BUSY_TIMEOUT_MS })`. Es el único lugar que abre la base.
- `src/shared/app-config.ts`: constante nueva `DATABASE_BUSY_TIMEOUT_MS = 250` (decisiones 1 y 3).
- Pruebas: `tests/db-open.test.ts` (prueba nueva) y las pruebas de archivo bloqueado que hoy esperan 5 s: `tests/db-migrate.test.ts`, `tests/db-premigration-copy.test.ts`, `tests/migration-001-contacts.test.ts`, `tests/migration-002-contact-details.test.ts`, `tests/contacts-stage.test.ts` y `tests/follow-ups-handlers.test.ts`.

## Situación actual (leída en el código)

- `openDatabase` llama a `new Database(filePath)` sin opciones: espera hasta 5000 ms cada vez que encuentra el archivo bloqueado.
- Los canales de escritura ya responden bien cuando se rinde: `contact-save-failed`, `stage-change-failed` y `follow-up-save-failed` dicen «Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa». El problema es solo **cuánto tarda** en llegar ese mensaje.
- Los de lectura (`contact-load-failed`, `contact-list-failed`, `follow-up-load-failed`) dicen «Intentá de nuevo». En WAL una lectura casi nunca queda bloqueada.
- Al arrancar, `describeStartupError` convierte `SQLITE_BUSY` y `SQLITE_LOCKED` en «No se pudo escribir en el archivo de datos. Revisá que no esté abierto en otro programa…» y la app se cierra sin abrir la ventana.
- Las pruebas de handlers fuerzan `busy_timeout = 0` a mano; las de migración y copia previa esperan los 5 s reales y por eso llevan un límite de 15 000 ms y un comentario que lo explica.

## Alcance

Entra:
- Abrir la base con un tiempo de espera de 250 ms, pasado como opción del constructor, igual para el arranque y para los canales (decisiones 1, 2 y 4).
- La constante `DATABASE_BUSY_TIMEOUT_MS` en `src/shared/app-config.ts`, único lugar donde aparece el número (decisión 3).
- Prueba nueva en `tests/db-open.test.ts`: la conexión que devuelve `openDatabase` tiene `busy_timeout` igual a la constante.
- Ajustar las pruebas de archivo bloqueado: quitar el límite de 15 000 ms para que el límite por defecto de Vitest (5 s) haga fallar la prueba si la espera vuelve a ser de 5 s, y dejar de forzar `busy_timeout = 0` en las pruebas de handlers, para que prueben el valor real (decisión 5).

No entra:
- Cambiar los textos de error de los canales o del arranque. Ya dicen qué revisar.
- Reintentos automáticos en los canales.
- Bloqueos a nivel del sistema operativo (OneDrive, antivirus): no producen `SQLITE_BUSY` sino errores de entrada y salida o de apertura, y no pasan por el `busy_timeout` (ver riesgos).
- La conexión de solo lectura que abre `premigration-copy.ts` para comprobar la copia: abre otro archivo que nadie más tiene tomado.
- Registrar la causa técnica del error (T-47).
- Mover el trabajo de la base fuera del proceso principal.
- Que se acumulen copias `.bak` si el coach reintenta varias veces con el archivo bloqueado durante una migración (comportamiento de T-06; ver riesgos).

## Al arrancar

El mismo valor rige en `openDatabase`, que corre antes de abrir la ventana:
- **Lectura de la versión** (`planMigrations`) y **copia previa** (`VACUUM INTO`): solo leen. En WAL otra conexión no las bloquea. Si el archivo todavía no está en WAL y otro programa tiene un bloqueo exclusivo, la que falla es la lectura de `user_version` en `planMigrations`, antes de la copia: al pasar el tiempo de espera da `SQLITE_BUSY` y el coach ve el mensaje de `describeStartupError` («No se pudo escribir en el archivo de datos. Revisá que no esté abierto en otro programa… El archivo no se modificó.»), no el de `PremigrationCopyError`. No cambia nada, no queda ninguna copia `.bak` y el mensaje no lleva la ruta.
- **Migración**: necesita escribir. Si está bloqueada, la transacción se deshace, la base sigue en su versión y el coach ve el mensaje de archivo bloqueado de `describeStartupError`. Si la copia ya se había guardado, queda en la carpeta (comportamiento de T-06).
- **Pasar a WAL** (solo la primera vez): necesita acceso exclusivo; si falla, las migraciones ya quedaron confirmadas y el siguiente arranque lo reintenta.
- En los tres casos el resultado es el de hoy, pero sin esperar 5 s con la app sin ventana.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea, con una sola excepción aprobada (decisión 5).
- **Excepción aprobada por Gabriel (2 dic 2026):** se borran solo los dos comentarios que esta tarea vuelve falsos, «better-sqlite3 espera 5 s a que se libere el archivo antes de rendirse», en `tests/db-migrate.test.ts` y `tests/db-premigration-copy.test.ts`. Ningún otro comentario existente se borra.
- Se quita el límite de 15 000 ms de las cuatro pruebas de archivo bloqueado: `tests/db-migrate.test.ts`, `tests/db-premigration-copy.test.ts`, `tests/migration-001-contacts.test.ts` y `tests/migration-002-contact-details.test.ts`.
- Se quitan los `busy_timeout = 0` forzados a mano en `tests/contacts-stage.test.ts` y `tests/follow-ups-handlers.test.ts`; esas pruebas usan el valor real.

Caso normal
- `openDatabase` devuelve una conexión cuyo `busy_timeout` es 250, leído con `db.pragma('busy_timeout', { simple: true })` y comparado con `DATABASE_BUSY_TIMEOUT_MS`.
- El valor se pasa en el constructor (`new Database(filePath, { timeout: DATABASE_BUSY_TIMEOUT_MS })`), no con un `PRAGMA busy_timeout` posterior.
- El número 250 aparece una sola vez, en `src/shared/app-config.ts`; `open.ts` importa la constante.
- El arranque y los canales usan la misma conexión y el mismo valor; no hay un segundo valor para el arranque.
- Todas las pruebas existentes siguen pasando sin cambiar lo que comprueban.

Dato inválido o faltante
- Archivo que no es una base de datos o carpeta que no existe: falla igual que hoy (pruebas actuales de `db-open.test.ts`).
- Base de versión futura: se rechaza sin tocarla, como hoy.

Servicio externo caído
- Otra conexión con `BEGIN EXCLUSIVE` al arrancar sin migraciones pendientes: `openDatabase` falla con el mensaje de archivo bloqueado y la prueba termina dentro del límite por defecto de Vitest.
- Otra conexión con `BEGIN EXCLUSIVE` y una migración pendiente (base sin WAL): no se migra, no queda copia `.bak` y el mensaje dice que no se cambió nada, sin la ruta.
- Otra conexión con `BEGIN IMMEDIATE` o `BEGIN EXCLUSIVE` mientras se crea un contacto, se cambia una etapa o se fija un seguimiento: el canal devuelve su mensaje de siempre, nada cambia y la respuesta llega dentro del límite por defecto de Vitest, sin forzar `busy_timeout = 0` en la prueba.
- Disco lleno o archivo de solo lectura: igual que hoy.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio. La prueba determinista es leer `db.pragma('busy_timeout', { simple: true })`. Las de archivo bloqueado usan dos conexiones, como las actuales: en un solo hilo no se puede liberar el bloqueo mientras la otra espera, así que lo que se comprueba es que **se rinde rápido y deja todo como estaba**, no que espere. No se mide el tiempo con un umbral fino (sería frágil en CI); el límite por defecto de Vitest frena una regresión a 5 s.
- Prueba manual en Windows, con datos ficticios: abrir `datos.db` en un visor de SQLite, iniciar una escritura sin confirmarla, y crear un contacto en la app. El mensaje aparece en menos de un segundo y la ventana no se congela. Repetir al arrancar la app.
- Verificador independiente: recibe solo esta ficha y busca:
  - Otro lugar del código que abra el archivo de datos con `new Database(` sin pasar por `openDatabase` (y por lo tanto con 5000 ms).
  - Que el valor se aplique **después** de la primera sentencia que toca el archivo (por ejemplo, un `PRAGMA busy_timeout` puesto debajo de `planMigrations`).
  - Un valor de 0, o uno tan alto que siga congelando la ventana.
  - Una prueba que siga forzando `busy_timeout` a mano y por eso no pruebe el valor real.
  - Algún camino en que, con el archivo bloqueado, quede una copia `.parcial`, una base a medio migrar o un mensaje con la ruta del archivo.
  - Comentarios nuevos en el diff.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia (sobre todo el valor elegido).
- Archivos tocados y comandos ejecutados, con su salida real (incluido el tiempo total de `npm test` antes y después: debería bajar unos 20 s por las cuatro pruebas que hoy esperan 5 s).
- PR de menos de 400 líneas (se espera muy por debajo), rama `fix/busy-timeout-corto`, commits con prefijo `fix:`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte corto: qué es `busy_timeout`, por qué un proceso síncrono se congela y por qué 0 no es la respuesta.

## Decisiones de diseño

Aprobadas por Gabriel Morales el 2 dic 2026, tal como se recomendaron:

1. **Valor: 250 ms.** Con 0, cualquier bloqueo de milisegundos que hoy se resuelve solo (otro lector terminando, un checkpoint del WAL, un visor que consulta) haría fallar la escritura y el coach vería un error sin motivo real. 250 ms alcanza para esos casos y es una pausa que el coach casi no percibe. Como `requestSingleInstanceLock` impide abrir dos CoachDesk a la vez, el único que puede bloquear es un programa externo, y esos bloqueos no se sueltan en un segundo: esperar más no sirve. Se descartaron 100 ms (más ágil, algo más de errores sin motivo) y 1000 ms (más tolerante, pausa ya visible).
2. **Cómo se aplica: como opción del constructor**, `new Database(filePath, { timeout })`. Rige desde antes de la primera sentencia, así no depende del orden de las líneas en `openDatabase`. Un `PRAGMA busy_timeout` hace lo mismo en SQLite, pero quedaría expuesto a que alguien lo mueva debajo de `planMigrations`. Se comprueba igual en los dos casos, leyendo el pragma.
3. **Dónde vive el valor: en `src/shared/app-config.ts`, como `DATABASE_BUSY_TIMEOUT_MS`.** Es donde CLAUDE.md dice que vive la configuración, y el nombre dice la unidad. Se acepta que ese archivo también lo importa la interfaz, aunque el valor solo lo usa el proceso principal.
4. **Un solo valor, también al arrancar.** Al arrancar no hay ventana, así que 5 s no congelan nada, pero sí parecen «la app no abre». Un valor más largo solo en el arranque agrega una segunda configuración sin un caso real que la justifique.
5. **Excepción aprobada a la regla de no borrar comentarios:** se borra solo el comentario «better-sqlite3 espera 5 s…» de `tests/db-migrate.test.ts` y `tests/db-premigration-copy.test.ts`, porque después de esta tarea diría algo falso. Además se quita el límite de 15 000 ms de esas dos pruebas y de `tests/migration-001-contacts.test.ts` y `tests/migration-002-contact-details.test.ts`, y los `busy_timeout = 0` forzados a mano en las pruebas de handlers. Queda explícito en los criterios de aceptación.
6. **Se acepta el peor caso medido** (Gabriel, 2 dic 2026): con el archivo sin WAL, el arranque tarda unos 750 ms en rendirse, porque choca varias veces con el bloqueo y cada choque espera hasta 250 ms; en WAL, unos 350-400 ms. Los dos quedan por debajo de 1 s.

## Riesgos

- **OneDrive o un antivirus bloquean el archivo a nivel de Windows**, no de SQLite. En ese caso el error es de entrada y salida o de apertura (`SQLITE_IOERR`, `SQLITE_CANTOPEN`), no `SQLITE_BUSY`: no hay espera, pero `describeStartupError` lo muestra con el mensaje genérico («No se pudo abrir el archivo de datos…») en vez del de archivo bloqueado. Señal temprana: en la prueba manual con la carpeta en OneDrive, el mensaje no menciona «otro programa». Plan B: tarea aparte para sumar esos códigos al mensaje (requiere reproducirlo primero).
- **250 ms se queda corto** y aparecen errores de guardado sin un programa externo visible. Señal temprana: reportes de «No se pudo guardar» que se resuelven solos al reintentar. Plan B: subir el valor en la constante (un solo cambio) o agregar un reintento único en los canales de escritura.
- **Se acumulan copias `.bak`** si el coach reintenta varias veces abrir la app con el archivo bloqueado durante una migración: cada intento guarda una copia nueva antes de chocar con el bloqueo. Con el timeout corto los intentos son más rápidos. Señal temprana: varias copias `-2`, `-3` del mismo día en la carpeta. Plan B: tarea aparte para comprobar el bloqueo de escritura antes de copiar (decisión de T-06, no de esta tarea).
