# Apuntes — T-61: pruebas rápidas en CI

Fecha: 2026-12-07 · PR #54 · ficha en [docs/tareas/T-61-pruebas-lentas-ci.md](../tareas/T-61-pruebas-lentas-ci.md)

Aquí solo va lo nuevo. Cómo abre la base `openDatabase` y por qué es el único lugar que la abre, en [T-05](2026-11-24-T-05-migraciones-al-abrir.md). El `busy_timeout` y las pruebas con otra conexión que bloquea, en [T-57](2026-12-02-T-57-busy-timeout.md). La transacción que se deshace con un `TEMP TRIGGER`, en [T-19](2026-12-04-T-19-convertir-a-cliente.md).

## 1. Qué se construyó

- Las pruebas que no necesitan un archivo ahora usan una base que vive solo en la memoria de la computadora, que se crea y se descarta mucho más rápido que una en disco.
- En GitHub, las pruebas pasaron de tardar 135 s a 37 s, y en la computadora de Gabriel de 7 s a 4 s.
- En GitHub cada prueba tiene hasta 20 s antes de darse por fallida, para que un momento lento de la máquina de GitHub no tumbe un PR. En local sigue el límite de 5 s.

## 2. El flujo: corre una prueba de `memberships-handlers` en el CI

1. GitHub arranca una máquina Windows nueva, instala las dependencias y corre `npm test`. Pone la variable de entorno `CI=true`.
2. Vitest lee `vitest.config.ts`. Como existe `process.env.CI`, el límite por prueba es de 20 s.
3. Vitest reparte los 36 archivos de pruebas entre varios procesos que corren a la vez.
4. Una prueba de conversión llama a `open()`. En este archivo, `open()` ahora llama a `openTestDatabase()`.
5. `openTestDatabase()` llama a `openDatabase(':memory:')`. Es el mismo código que usa la app: activa las claves foráneas, pone el `busy_timeout` y corre las cuatro migraciones. Pero no crea ningún archivo.
6. La prueba guarda y lee como siempre. Al terminar, la base se cierra y desaparece.
7. Una prueba de «archivo bloqueado» del mismo archivo llama a `openOnDisk()`, que crea una carpeta temporal y un archivo `datos.db` como antes, porque necesita que otra conexión abra **el mismo archivo** y lo bloquee.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `tests/support/test-database.ts` | `openTestDatabase()`: abre una base en memoria a través de `openDatabase` |
| `vitest.config.ts` | `testTimeout`: 20 s si existe `CI`, 5 s si no |
| Los 8 archivos de pruebas más lentos | `open()` pasa a memoria; `openOnDisk()` conserva la forma de antes para las pruebas que necesitan el archivo |
| `docs/tareas/T-61-…` | La ficha, con el diagnóstico y la tabla de tiempos |

## 4. Conceptos nuevos

**Base en memoria.** SQLite acepta el nombre especial `:memory:` en lugar de una ruta. La base existe solo mientras la conexión está abierta, en la memoria del proceso: no se escribe nada en el disco. Se crea en una fracción del tiempo, porque no hay que crear carpetas, archivos ni el `-wal`, y no hay que esperar al disco. Cada conexión a `:memory:` es una base **distinta**: dos conexiones no ven los mismos datos.

**Qué no se puede probar en memoria.** Todo lo que depende de que haya un archivo:
- **Que otra conexión lo bloquee.** En memoria, la segunda conexión abriría otra base vacía y no bloquearía nada.
- **Solo lectura, disco lleno real y copia previa.** Son propiedades del archivo o de la carpeta.
- **Migrar una base vieja y reabrir.** Hace falta un archivo que sobreviva a cerrar la conexión.
- **Que un mensaje de error no muestre la ruta.** En memoria no hay ruta, así que la comprobación quedaría vacía y siempre pasaría.

Una prueba que pasa a memoria y ya no puede fallar es peor que una prueba lenta: da confianza falsa. Por eso la regla fue «si dudás, en disco».

**Las pruebas siguen pasando por el código de la app.** El ayudante no usa `new Database(':memory:')` sino `openDatabase(':memory:')`. Si usara `new Database`, las pruebas no tendrían las claves foráneas activadas ni las migraciones de la app, y podrían pasar con una base distinta de la real. El verificador lo comprobó: con las claves foráneas apagadas en `open.ts`, fallan 11 pruebas que corren en memoria.

**Por qué el disco del CI es lento.** La máquina de GitHub es compartida y su disco tiene picos. Además, el antivirus de Windows revisa cada archivo nuevo. Con una base por prueba, eran unos 500 archivos nuevos (más sus `-wal`) en cada corrida. Por eso una prueba trivial podía tardar 2,8 s.

**Una red de seguridad que no esconde problemas.** El límite de tiempo existe para detectar pruebas colgadas. En CI se subió a 20 s, porque ahí la lentitud no depende del código. En local quedó en 5 s, así que si una prueba se vuelve lenta por un cambio nuestro, se nota enseguida. Una prueba que se cuelga de verdad sigue fallando en los dos lados.

**Un mutante para probar una prueba.** Para saber si una prueba sirve, se rompe a propósito el código que debería cubrir y se mira si falla. El verificador apagó las claves foráneas, sacó la transacción de la conversión y puso el `busy_timeout` en 0. En los tres casos fallaron las pruebas esperadas, y después revirtió los cambios.

## 5. Por qué se hizo así y no de otra forma

- **Memoria y no solo más tiempo (decisión 1).** Subir el límite habría frenado las fallas, pero no el crecimiento: el CI pasó de 93 s a 135 s en dos PR. Con memoria, la causa desaparece.
- **`open()` es la de memoria.** Son la mayoría, así que esas pruebas no cambian ninguna línea. Las que quedan en disco solo cambian `open(` por `openOnDisk(`. Es fácil revisar que ninguna prueba cambió lo que comprueba.
- **No se tocó el antivirus del runner (decisión 4).** Habría sido una línea, pero es un cambio de seguridad, y la meta se cumplió sin él.
- **No se tocó `src/` (decisión 5).** `openDatabase(':memory:')` funcionó tal como está: en una base nueva no hay copia previa, y SQLite ignora el modo WAL en memoria sin dar error.

## 6. Qué podría romperse

- **Una prueba nueva que necesita el archivo y se escribe con `open()`.** Pasaría en memoria sin probar lo que dice. Al escribir una prueba de bloqueo, solo lectura, disco lleno o reabrir, hay que usar `openOnDisk()`.
- **Archivos de pruebas nuevos que abren en disco por costumbre.** Hoy el más lento es `memberships-list-handlers`, que no estaba entre los 8 y sigue en disco. Si los tiempos vuelven a crecer, hay que convertir los que falten.
- **`CI=false` en local.** Cualquier valor de `CI` activa los 20 s. GitHub pone `CI=true`, así que no afecta, pero quien la ponga a mano pierde la alarma de 5 s.

## 7. Tres preguntas de autoevaluación

1. Una prueba abre con `open()` (en memoria), abre una segunda conexión con `new Database(':memory:')`, le hace `BEGIN EXCLUSIVE` y espera que guardar un contacto falle por bloqueo. ¿Qué pasa y por qué?
2. ¿Por qué el ayudante llama a `openDatabase(':memory:')` y no a `new Database(':memory:')`?
3. Si el límite de 20 s también se pusiera en local, ¿qué problema dejaríamos de ver?

### Respuestas

1. La prueba falla, o peor, pasa por otro motivo. La segunda conexión a `:memory:` abre **otra base**, vacía e independiente. Su `BEGIN EXCLUSIVE` no bloquea la primera, así que guardar el contacto funciona. Para probar un bloqueo hacen falta dos conexiones al mismo archivo: `openOnDisk()`.
2. Para que las pruebas pasen por el mismo código que la app: claves foráneas activadas, `busy_timeout` y las migraciones reales. Con `new Database`, la base de la prueba no tendría las reglas de la app, y una prueba podría pasar aunque la app fallara.
3. Una prueba que se vuelve lenta por un cambio nuestro, por ejemplo un bucle que escribe mil filas sin transacción. En local, con 5 s, falla y se nota antes de abrir el PR. Con 20 s pasaría sin que nadie se enterara, y el CI volvería a crecer.
