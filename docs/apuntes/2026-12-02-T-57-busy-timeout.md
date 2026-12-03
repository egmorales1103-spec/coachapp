# Apuntes — T-57: `busy_timeout` corto al abrir la base

PR #29 · rama `fix/busy-timeout-corto` · ficha `docs/tareas/T-57-busy-timeout.md`

Este apunte da por sabidos WAL (T-02, T-06) y el código de error `SQLITE_BUSY` (T-05). Se enfoca en lo nuevo:
- por qué una espera congela la ventana;
- qué es el `busy_timeout`;
- los niveles de bloqueo de SQLite;
- por qué las pruebas usan un proceso hijo;
- la prueba de mutación.

## Orden de lectura (unos 25 minutos)

| # | Archivo | Minutos | Qué mirar |
|---|---|---|---|
| 1 | `src/shared/app-config.ts` y `src/main/db/open.ts` | 3 | El cambio entero: una constante y un argumento en el constructor |
| 2 | `tests/support/lock-holder.ts` | 8 | Cómo un proceso hijo toma el archivo y lo suelta |
| 3 | `tests/db-migrate.test.ts`, pruebas de archivo bloqueado | 7 | El bloqueo breve que se resuelve solo y el paso a WAL bloqueado |
| 4 | `tests/contacts-handlers.test.ts`, el `it.each` con IMMEDIATE y EXCLUSIVE | 7 | La misma prueba con los dos modos de bloqueo |

## 1. Qué se construyó

Si otro programa tiene abierto el archivo de datos, la app ya avisaba con un mensaje claro, pero tardaba 5 segundos y mientras tanto la ventana quedaba congelada.
Ahora espera como mucho un cuarto de segundo por intento y avisa enseguida.
El cambio de código son 5 líneas; casi todo el trabajo está en probar que funciona.

## 2. El flujo: qué pasa cuando el coach guarda un contacto y otro programa tiene el archivo tomado

1. El coach tiene abierta la base de desarrollo en un visor de SQLite, que dejó una transacción sin terminar. Ese programa tiene el **bloqueo de escritura**.
2. En CoachDesk pulsa «Guardar». El canal `contacts:create` llega al proceso principal.
3. El handler abre una transacción `immediate`, que pide permiso de escritura antes de leer (T-11). SQLite responde «ocupado».
4. **Antes de T-57:** better-sqlite3 reintentaba durante 5000 ms, el valor por defecto. El proceso principal estaba esperando, así que no atendía nada más: la ventana no respondía a clics ni a teclas.
5. **Ahora:** reintenta durante 250 ms (`DATABASE_BUSY_TIMEOUT_MS`). Si el otro programa suelta el archivo en ese tiempo, el guardado sigue como si nada. Si no, SQLite lanza `SQLITE_BUSY`.
6. El handler atrapa el error, la transacción no escribió nada y la pantalla recibe `contact-save-failed`: «…revisá que el archivo no esté abierto en otro programa».
7. En total, el coach espera unos 350 a 400 ms en vez de 5 s.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/shared/app-config.ts` | `DATABASE_BUSY_TIMEOUT_MS = 250`. El número vive solo aquí. |
| `src/main/db/open.ts` | `new Database(filePath, { timeout: DATABASE_BUSY_TIMEOUT_MS })`. |
| `tests/support/lock-holder.ts` (nuevo) | Lanza un proceso hijo que bloquea el archivo durante un tiempo y lo suelta. |
| `tests/db-open.test.ts` | Lee el valor real con `db.pragma('busy_timeout')` y prueba el arranque con el archivo bloqueado. |
| `tests/db-migrate.test.ts`, `tests/migration-002-…` | Bloqueo breve al arrancar, paso a WAL bloqueado y migración bloqueada con la copia ya hecha. |
| `tests/contacts-handlers.test.ts`, `contacts-stage`, `follow-ups-handlers` | Cada canal de escritura con los dos modos de bloqueo, y el bloqueo breve al crear un contacto. |
| `tests/db-premigration-copy.test.ts`, `migration-001-…` | Se quitaron los límites de 15 s y los dos comentarios que habrían quedado falsos. |

## 4. Conceptos nuevos

**Por qué una espera congela la ventana.** El proceso principal de Electron hace una cosa a la vez: recibe un mensaje de la interfaz, lo atiende, responde y pasa al siguiente. better-sqlite3 es **síncrono**: cuando SQLite espera, el proceso principal entero espera con él. Mientras tanto, la interfaz no recibe respuesta a nada. Por eso 5 s de espera en la base son 5 s de ventana muerta.

**`busy_timeout`: cuánto insistir antes de rendirse.** Cuando SQLite encuentra el archivo ocupado, puede rendirse al instante o reintentar un rato. El `busy_timeout` es ese rato. Es como una puerta de baño ocupada: con 0 te vas apenas ves el cartel, y con 5 s te quedás esperando aunque el otro tarde media hora. Con 250 ms esperás lo justo para que se resuelvan los bloqueos de milisegundos, que son normales y se sueltan solos, sin quedarte parado cuando el que bloquea es otro programa que no lo va a soltar pronto.

**Por qué el peor caso son unos 750 ms y no 250.** El valor es por **intento**, no por operación. Si el archivo todavía no está en WAL, abrir la app choca con el bloqueo más de una vez (al leer la versión, al migrar, al cerrar), y cada choque espera hasta 250 ms. Se midió y se aceptó (decisión 6): sigue por debajo de 1 s.

**Niveles de bloqueo de SQLite.** SQLite no bloquea todo o nada: tiene niveles.
- Una transacción normal lee sin pedir nada especial.
- `BEGIN IMMEDIATE` toma el permiso de **escritura**. Los demás todavía pueden leer, pero nadie más puede escribir.
- `BEGIN EXCLUSIVE` es más fuerte. En una base sin WAL, ni siquiera deja leer.

Con WAL, que es el estado normal de la app, los lectores casi nunca se bloquean; por eso las pruebas del arranque sin migraciones usan una base que todavía no está en WAL. Las pruebas de los canales usan los dos modos con `it.each`, para cubrir los dos tipos de choque.

**Por qué las pruebas necesitan un proceso hijo.** Para probar que «un bloqueo que se suelta a los 50 ms se resuelve solo», alguien tiene que soltar el bloqueo **mientras** la app espera. Pero la app espera de forma síncrona: si el bloqueo lo tuviera otra conexión dentro del mismo proceso de la prueba, nunca llegaría a soltarlo, porque el proceso está detenido esperando. Por eso `lock-holder.ts` lanza un **proceso aparte** con `spawn`, que toma el bloqueo, avisa «locked», espera 50 ms y lo suelta por su cuenta. La prueba espera ese aviso, intenta guardar y comprueba que salió bien. El `afterEach` llama a `stop()` para que el proceso hijo nunca quede vivo si la prueba falla.

**Prueba de mutación: romper el código a propósito.** Una prueba que pasa no demuestra que prueba algo. Para comprobarlo, se rompe el código a propósito y se mira si la prueba falla. En T-57 se hizo dos veces:
- Volver a `new Database(filePath)`, sin timeout: fallan 10 pruebas, porque el límite de 5 s de Vitest corta la espera de 5 s.
- Poner `DATABASE_BUSY_TIMEOUT_MS = 0`: fallan las dos pruebas de bloqueo breve. Eso demuestra que de verdad chocan con el bloqueo y que los 250 ms son los que las salvan.

**Probar sin medir tiempos finos.** Una prueba del tipo «tiene que tardar menos de 450 ms» falla en una computadora lenta o cargada, aunque el código esté bien. Por eso la ficha pide comprobar el **resultado** (guardó, o falló con el mensaje correcto y sin cambiar nada) y el **valor configurado** (`db.pragma('busy_timeout')`), no cronometrar. El único límite de tiempo es el que ya trae Vitest, de 5 s, y alcanza para detectar si alguien vuelve al valor por defecto.

## 5. Por qué se hizo así y no de otra forma

| Decisión | Alternativa descartada | Por qué |
|---|---|---|
| 250 ms | 0 ms | Con 0, un bloqueo de milisegundos que se suelta solo daría un error de guardado sin motivo real. Medido: con 0, un bloqueo de 50 ms falla al instante; con 250, guarda en unos 80 ms. |
| 250 ms | 1000 ms o más | El bloqueo de otro programa no se suelta en un segundo. Esperar más solo congela la ventana más tiempo. Dos CoachDesk a la vez no pueden existir (`requestSingleInstanceLock`). |
| Opción del constructor | `db.pragma('busy_timeout = 250')` | En el constructor rige desde antes de la primera sentencia. Un `PRAGMA` dependería de que nadie agregue algo antes de esa línea. |
| La constante en `app-config.ts` | Un número suelto en `open.ts` | CLAUDE.md: la configuración vive ahí. Una prueba compara el valor real contra la constante, sin repetir el 250. |
| Un solo valor, también al arrancar | Un valor más largo para el arranque | Una segunda configuración sin un caso real que la justifique. |
| Borrar dos comentarios existentes | Dejarlos | Decían «better-sqlite3 espera 5 s», que después del cambio es falso. Fue una excepción aprobada; ningún otro comentario se tocó. |

## 6. Qué podría romperse

1. **OneDrive o un antivirus.** Bloquean el archivo desde Windows, no desde SQLite. El error puede ser `SQLITE_IOERR` o `SQLITE_CANTOPEN`, que no pasan por esta espera, y al arrancar el coach vería el mensaje genérico. Hay que reproducirlo antes de hacer algo; si pasa, va como tarea aparte.
2. **250 ms puede quedarse corto** si algún día aparece un bloqueo legítimo más largo, por ejemplo un respaldo que escribe mucho. La señal serían errores de guardado que se resuelven al reintentar. Se corrige subiendo la constante o con un reintento único en los canales.
3. **Otra conexión a la base que no pase por `openDatabase`.** No tendría el timeout. Hoy solo existe la de `premigration-copy.ts`, que abre la **copia** en solo lectura y queda fuera del alcance.
4. **Copias `.bak` acumuladas.** Si el coach reintenta abrir la app varias veces con el archivo bloqueado durante una migración, cada intento guarda una copia nueva. Viene de T-06.

## 7. Rompelo vos (predicciones: comprobalas)

Antes de cada experimento, anotá qué esperás. Corré `npx vitest run tests/db-migrate.test.ts tests/contacts-handlers.test.ts` y deshacé el cambio.

1. Poné `DATABASE_BUSY_TIMEOUT_MS = 0`. ¿Qué pruebas fallan y por qué justo esas?
2. Poné `DATABASE_BUSY_TIMEOUT_MS = 5000`. ¿Qué pasa con las pruebas de archivo bloqueado? (Pista: Vitest corta cada prueba a los 5 s.)
3. En `lock-holder.ts`, cambiá el proceso hijo por una segunda conexión abierta en la misma prueba, con un `setTimeout` que haga `ROLLBACK` a los 50 ms. ¿Se resuelve el bloqueo breve? ¿Por qué no?

## 8. Tres preguntas de autoevaluación

1. ¿Por qué 5 s de espera en la base congelan toda la ventana y no solo el botón «Guardar»?
2. ¿Por qué no se eligió 0 ms, si lo que se quería era avisar rápido?
3. ¿Por qué la prueba del bloqueo breve necesita un proceso aparte?

### Respuestas

1. Porque better-sqlite3 es síncrono y el proceso principal atiende una cosa a la vez. Mientras SQLite espera, el proceso principal no responde ningún mensaje de la interfaz, ni este ni otro.
2. Porque hay bloqueos de milisegundos que son normales y se sueltan solos. Con 0, el coach vería «no se pudo guardar» sin un problema real. Con 250 ms, esos bloqueos se resuelven solos y los de otro programa igual se informan enseguida.
3. Porque la app espera de forma síncrona. Si el bloqueo lo tuviera otra conexión del mismo proceso, no podría soltarlo mientras la app espera, porque el proceso está detenido. Un proceso aparte corre por su cuenta y suelta el bloqueo a los 50 ms.

## Guion para explicarlo antes del merge

1. Si otro programa tenía abierto el archivo de datos, la app tardaba 5 s en avisar y la ventana quedaba congelada mientras tanto. Este PR lo baja a menos de 1 s.
2. La causa: better-sqlite3 reintenta 5 s por defecto cuando el archivo está ocupado, y como es síncrono, el proceso principal no atiende la interfaz durante esa espera.
3. El cambio: abrir la base con un `timeout` de 250 ms, pasado en el constructor para que rija desde la primera sentencia. El valor vive en `app-config.ts`.
4. Elegí 250 y no 0 porque hay bloqueos de milisegundos que se sueltan solos. Con 0 aparecerían errores sin motivo. Se midió: con 0, un bloqueo de 50 ms falla; con 250, se guarda.
5. Acepté que el peor caso, con el archivo todavía sin WAL al arrancar, sea de unos 750 ms, porque choca con el bloqueo varias veces. Sigue por debajo de 1 s.
6. Las pruebas usan un proceso hijo para tomar y soltar el bloqueo, porque dentro del mismo proceso no se podría soltar mientras la app espera. No miden tiempos finos: comprueban el resultado y el valor configurado.
7. El verificador independiente probó los 5 canales de escritura con dos tipos de bloqueo, el arranque, la copia previa, la migración y el paso a WAL, y no encontró nada que bloquee. Se comprobó que las pruebas fallan si alguien vuelve al valor anterior.
