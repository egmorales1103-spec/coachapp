# Apuntes — T-14: reglas y canal de seguimientos

PR #25 · rama `feat/seguimientos` · ficha `docs/tareas/T-14-reglas-canal-seguimientos.md`

Este apunte da por sabidos varios conceptos de apuntes anteriores:
- el índice único parcial «un pendiente por contacto» (T-10);
- las fechas como texto `AAAA-MM-DD` y «hoy» como parámetro (T-16);
- las clases `\p{...}` en expresiones regulares (T-11);
- `.immediate()` (T-11);
- `Object.hasOwn` (T-13).

Se enfoca en lo nuevo:
- el *upsert*;
- un dato que se calcula y no se guarda;
- una transacción con una escritura opcional;
- cómo contar caracteres de verdad.

## Orden de lectura (unos 35 minutos)

| # | Archivo | Minutos | Qué mirar |
|---|---|---|---|
| 1 | `src/shared/rules/follow-up.ts` | 10 | `validateFollowUpNote` (el orden de los controles) e `isFollowUpOverdue` |
| 2 | `src/main/follow-ups/repository.ts` | 7 | `upsertPendingFollowUp`: el `INSERT … ON CONFLICT … DO UPDATE` |
| 3 | `src/main/follow-ups/handlers.ts` | 10 | Qué se valida antes de abrir la transacción y la escritura opcional en `completeFollowUpHandler` |
| 4 | `tests/follow-ups-handlers.test.ts`, bloque «nunca dos pendientes» | 8 | Cómo se intenta romper la regla de un solo pendiente |

## 1. Qué se construyó

El coach puede anotar cuándo volver a escribirle a alguien, con una fecha opcional y una nota corta, y marcarlo como hecho.
La app sabe qué seguimientos están atrasados, salvo los de personas perdidas.
No hay pantalla todavía: la usa T-15 (pipeline), y el dashboard (T-35) va a contar los atrasados con esta misma regla.

## 2. El flujo: qué pasa cuando el coach completa un seguimiento y fija el siguiente

Ejemplo: Ana tiene pendiente «Mandar precios» para el 28/11. Hoy es 2 dic. El coach lo marca como hecho y anota «Confirmar si arranca» para el 9 dic.

1. La pantalla (futura) llama a `window.api.completeFollowUp({ contactId: 7, next: { dueOn: '2026-12-09', note: 'Confirmar si arranca' } })`.
2. El preload lo manda por `followUps:complete` al proceso principal.
3. **Antes de tocar la base**, `completeFollowUpHandler` valida todo:
   1. `contactId` es un entero positivo y una propiedad **propia** del objeto (`readOwnField`).
   2. `next`, si viene, pasa por `validateFollowUpInput`: la fecha existe y la nota tiene entre 1 y 200 caracteres, en una sola línea.
   3. Lee «hoy» del reloj local y comprueba que sea una fecha válida. Si el reloj de Windows está roto, responde `clock-invalid`.
4. Abre una transacción `immediate`. Adentro:
   1. Busca la etapa del contacto. Si no existe, responde `contact-not-found`.
   2. Busca el pendiente. Si no hay, responde `follow-up-no-pending`. Todavía no se escribió nada.
   3. **Primera escritura:** marca el pendiente con `done_on = '2026-12-02'`.
   4. **Segunda escritura, opcional:** como vino `next`, hace el *upsert* del nuevo pendiente.
   5. Vuelve a leer y arma la respuesta: el pendiente nuevo con `overdue` calculado, y los hechos del más reciente al más viejo.
5. Si cualquier paso del punto 4 lanza un error (disco lleno, archivo bloqueado, base de solo lectura), todo se deshace. El seguimiento de «Mandar precios» **sigue pendiente**, no queda marcado como hecho sin su reemplazo.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/shared/rules/follow-up.ts` (nuevo) | Regla pura: valida la nota y la fecha, decide si está atrasado y lee solo propiedades propias. No toca la base ni el reloj. |
| `src/shared/follow-up.ts` (nuevo) | Tipos `FollowUp`, `PendingFollowUp` (con `overdue`) y `ContactFollowUps`. |
| `src/main/follow-ups/repository.ts` (nuevo) | Las consultas parametrizadas: buscar la etapa, el pendiente y los hechos, el *upsert* y marcar hecho. |
| `src/main/follow-ups/handlers.ts` (nuevo) | Los tres canales: validan, abren la transacción y arman la respuesta. |
| `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts` | Conectan los tres canales. |
| `src/shared/rules/contact.ts` | Una línea: exporta `trimBorderBlanks` para reutilizar el recorte de blancos del nombre. |
| `src/shared/rules/index.ts` | Exporta la regla nueva. |
| `tests/rules-follow-up.test.ts`, `tests/follow-ups-handlers.test.ts` (nuevos) | La regla sola y los canales contra una base temporal. |

## 4. Conceptos nuevos

**Upsert: insertar o, si ya existe, actualizar.** La palabra mezcla *update* e *insert*. El coach cambia de idea y fija otro seguimiento: si no había pendiente, hay que crearlo; si había, hay que reemplazarlo. Se podría hacer en dos pasos («¿hay pendiente? entonces UPDATE, si no INSERT»), pero SQLite lo resuelve en una sola sentencia:

```sql
INSERT INTO follow_ups (contact_id, due_on, note) VALUES (?, ?, ?)
ON CONFLICT (contact_id) WHERE done_on IS NULL
DO UPDATE SET due_on = excluded.due_on, note = excluded.note
```

Se lee así: «intentá insertar; si choca con el índice único de `contact_id` entre los pendientes, actualizá esa fila con los valores que intentaba insertar». `excluded` es el nombre que SQLite le da a la fila que no se pudo insertar. El `WHERE done_on IS NULL` no es un filtro cualquiera: tiene que coincidir con la condición del índice parcial de T-10, porque así SQLite sabe con qué índice se comparan los choques.

La ventaja es que la regla «uno pendiente a la vez» la impone la base. Aunque dos llamadas llegaran juntas, el índice no deja que haya dos.

**Un dato que se calcula y no se guarda.** `overdue` no es una columna. Cada vez que se lee un pendiente se calcula con `isFollowUpOverdue(seguimiento, etapa, hoy)`. Si se guardara, habría que actualizarlo todos los días a medianoche, y también cada vez que un contacto pasa a perdido o vuelve. Calculado, siempre está al día. Es la misma idea que «vencido» en los cobros (CLAUDE.md: «se calcula con la fecha; no se guarda»).

**Transacción con una escritura opcional.** Completar siempre escribe una vez (marcar hecho) y a veces dos (fijar el siguiente). Las dos van en la misma transacción, así que el coach nunca se queda con el seguimiento cerrado y sin el próximo que quería anotar. Fijate que `next` se valida **antes** de abrir la transacción: un error de tipeo en la nota nueva se detecta sin haber tocado nada.

**Contar caracteres de verdad.** En JavaScript, `'💪'.length` da **2**, no 1. Los textos se guardan en unidades de 16 bits (UTF-16) y un emoji ocupa dos. `[...texto]` separa el texto en caracteres reales (*code points*), y por eso la regla usa `[...trimmed].length` para el máximo de 200. SQLite, en cambio, cuenta caracteres reales con `length()`. Si la regla usara `.length`, una nota de 150 emojis se rechazaría aunque la base la aceptaría.

**Un tope barato antes del trabajo caro.** Antes de recortar y contar, la regla rechaza cualquier texto de más de 2000 unidades (`FOLLOW_UP_NOTE_INPUT_MAX_LENGTH`). Contar con `[...texto]` crea un arreglo; si alguien mandara un texto de millones de caracteres, ese arreglo sería enorme. El tope evita ese trabajo sin cambiar el resultado, porque un texto así nunca entra en 200 caracteres.

## 5. Por qué se hizo así y no de otra forma

| Decisión | Alternativa descartada | Por qué |
|---|---|---|
| *Upsert* apoyado en el índice parcial | Buscar el pendiente y después hacer UPDATE o INSERT | Una sola sentencia, y la base garantiza que no haya dos pendientes aunque el código se equivoque. |
| `setNext` actualiza el pendiente (decisión 2) | Marcar el anterior como hecho y crear uno nuevo | El coach cambió de idea; no hizo el seguimiento. Marcarlo hecho ensuciaría el historial. |
| `overdue` calculado al leer | Columna `overdue` | Siempre al día, sin tareas de medianoche y sin depender de la etapa guardada en otro lado. |
| La nota es obligatoria (decisión 4) | Opcional, como decía la ficha | La migración de T-10 ya la exige (`NOT NULL`, de 1 a 200) y D23 dice «nota corta». Hacerla opcional requería otra migración. |
| Nota de una sola línea (decisión 5) | Permitir saltos | Es corta, el campo de T-15 va a ser de una línea y se muestra igual en la lista y en el detalle. |
| Un perdido puede tener seguimiento (decisión 6) | Rechazarlo | Sirve para «volver a escribirle en marzo» antes de un reingreso. Nunca cuenta como atrasado (D23). |
| Una etapa desconocida no cuenta como atrasada | Contar todo lo que no sea `perdido` | Ante la duda, no alarmar. En la práctica no pasa: la etapa viene de la base, que tiene un `CHECK`. |
| El máximo de 200 vive en `shared` y una prueba lo compara con la migración | Importarlo de `main` | `shared` no puede depender de `main`. La prueba avisa si alguien cambia uno sin el otro. |

## 6. Qué podría romperse

1. **Que T-35 cuente los atrasados con su propia consulta.** Si el dashboard hace `WHERE due_on < hoy` en SQL sin excluir a los perdidos, sus números no van a coincidir con el pipeline. Tiene que usar `isFollowUpOverdue`, o una consulta probada contra ella.
2. **Que alguien cambie el índice de T-10.** El *upsert* depende de que la condición `WHERE done_on IS NULL` coincida exactamente con la del índice. Si una migración futura cambia el índice, el `INSERT` falla con un error de SQLite. Las pruebas lo detectarían enseguida.
3. **Cambiar el máximo de la nota en un solo lado.** La prueba que compara las dos constantes lo detecta, pero solo si se corre.
4. **Un archivo bloqueado congela la app unos 5 s.** No es de esta tarea: queda para T-57 (`busy_timeout` corto).
5. **Los errores de la base no dejan rastro.** El coach ve el mensaje, pero la causa no se registra. Queda para T-47.

## 7. Rompelo vos (predicciones: comprobalas)

Antes de cada experimento, anotá qué esperás. Después corré `npx vitest run tests/rules-follow-up.test.ts tests/follow-ups-handlers.test.ts` y deshacé el cambio.

1. En `upsertPendingFollowUp`, borrá la línea `WHERE done_on IS NULL` del `ON CONFLICT`. ¿Qué error da y cuántas pruebas fallan?
2. En `validateFollowUpNote`, cambiá `[...trimmed].length` por `trimmed.length`. ¿Qué prueba falla?
3. En `isFollowUpOverdue`, cambiá `isBefore(followUp.due_on, today)` por `!isBefore(today, followUp.due_on)`. ¿Qué caso de la ficha deja de cumplirse?

## 8. Tres preguntas de autoevaluación

1. El coach completa un seguimiento y fija el siguiente, pero el disco se llena justo al guardar el siguiente. ¿Cómo queda el seguimiento anterior y por qué?
2. ¿Por qué `overdue` no es una columna de la tabla?
3. Un contacto `perdido` tiene un seguimiento de hace un mes y el coach lo reingresa como `contactado`. ¿Qué devuelve `listForContact` antes y después?

### Respuestas

1. Sigue pendiente, sin `done_on`. Marcar hecho y fijar el siguiente van en la misma transacción. Cuando falla la segunda escritura, se deshace también la primera y el canal responde `follow-up-save-failed`.
2. Porque depende de «hoy» y de la etapa del contacto, que cambian solos. Guardado, habría que actualizarlo cada medianoche y en cada cambio de etapa. Calculado al leer, siempre está al día.
3. Antes, `overdue: false`, porque los perdidos no cuentan (D23). Después, `overdue: true`: tiene fecha, no está hecho, la fecha ya pasó y `contactado` sí cuenta. No hubo que cambiar nada en la base; el resultado cambia solo porque cambió la etapa.

## Guion para explicarlo antes del merge

1. Este PR agrega los seguimientos: fijar el próximo, completarlo y listar los de un contacto. Todavía no tiene pantalla; la usa T-15.
2. Cada contacto tiene como mucho un seguimiento pendiente. Lo garantiza el índice parcial de T-10, y el canal reemplaza el pendiente con un *upsert*: inserta y, si ya hay uno, lo actualiza.
3. Completar marca el pendiente como hecho con la fecha de hoy y, si se pide, fija el siguiente. Las dos cosas van en una transacción: si falla la segunda, la primera se deshace.
4. «Atrasado» no se guarda; se calcula al leer. Está atrasado si tiene fecha, no está hecho, la fecha es anterior a hoy y el contacto no está perdido. Un ex cliente sí cuenta. «Hoy» entra como parámetro, así que se puede probar con cualquier fecha.
5. Decidí que la nota sea obligatoria y de una línea, que se acepten fechas pasadas y que un perdido pueda tener seguimiento.
6. El verificador independiente intentó dejar dos pendientes de varias formas, incluso con dos conexiones a la vez y con el disco lleno de verdad, y no pudo. Sus observaciones se corrigieron: ahora solo se leen las propiedades propias de lo que llega y una etapa desconocida no cuenta como atrasada.
7. El PR es grande por las pruebas: unas 345 líneas son código. El bloqueo de 5 s con el archivo tomado y el registro de errores quedan para T-57 y T-47.
