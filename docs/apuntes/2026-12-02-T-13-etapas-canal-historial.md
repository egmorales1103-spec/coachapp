# Apuntes — T-13: regla de etapas y canal para mover, con historial

PR #22 · rama `feat/etapas-contacto` · ficha `docs/tareas/T-13-etapas-canal-mover-historial.md`

Este apunte da por sabidos la transacción (T-05), `Result` (T-16), `RETURNING` (T-08) y `.immediate()` (T-11). Se enfoca en lo nuevo: la máquina de estados como tabla, el motivo como permiso, la transacción con dos escrituras y la lectura por prototipo.

## Orden de lectura (unos 35 minutos)

| # | Archivo | Minutos | Qué mirar |
|---|---|---|---|
| 1 | `src/shared/rules/stage.ts` | 10 | La tabla `STAGE_TRANSITIONS` y cómo `canChangeStage` elige el mensaje |
| 2 | `src/main/contacts/handlers.ts`, `changeContactStageHandler` | 8 | Validar, leer la fecha, transacción con dos escrituras |
| 3 | `src/main/contacts/repository.ts`, las dos funciones nuevas | 3 | `UPDATE … RETURNING` e `INSERT` del historial |
| 4 | `tests/rules-stage.test.ts` | 7 | La tabla escrita a mano y la prueba del prototipo |
| 5 | `tests/contacts-stage.test.ts`, bloque «servicio externo caído» | 7 | Cómo se simula que falle la segunda escritura |

## 1. Qué se construyó

El coach puede mover a una persona entre etapas (lead, contactado, negociando, perdido) y cada cambio queda anotado con su fecha.
La app sabe qué cambios están prohibidos: nadie pasa a cliente sin membresía y un cliente no se pierde de un clic.
No hay pantalla todavía; la usa T-15. La conversión (T-19) y el cierre de membresía (T-29) usan la misma regla.

## 2. El flujo: qué pasa cuando se mueve a alguien de etapa

Ejemplo: Ana está en `lead` y el coach la pasa a `negociando`.

1. La pantalla (futura, T-15) llama a `window.api.changeContactStage({ id: 7, stage: 'negociando' })`.
2. El preload lo manda por el canal `contacts:changeStage` al proceso principal.
3. `changeContactStageHandler` recibe la entrada como `unknown`: no confía en nada que venga de la interfaz.
4. Valida el `id` con el validador que ya existía (T-11) y la etapa con `isContactStage`. Si la etapa no es una de las seis, responde `stage-invalid` y termina.
5. Lee la fecha de hoy **local** con `localToday()`, **antes** de abrir la transacción. Si el reloj falla, no se empezó a escribir nada.
6. Abre una transacción `immediate`. Adentro:
   1. Busca el contacto. Si no existe, devuelve `contact-not-found`.
   2. Pregunta a la regla: `canChangeStage('lead', 'negociando', 'manual')`. El canal **siempre** usa el motivo `manual`; si la entrada trae un `reason`, se ignora.
   3. Si la regla dice que no, devuelve ese error. Todavía no se escribió nada.
   4. **Primera escritura:** `UPDATE contacts SET stage = 'negociando'`, con `RETURNING` para devolver el contacto actualizado.
   5. **Segunda escritura:** `INSERT` en `contact_stage_changes` con desde `lead`, hacia `negociando` y la fecha.
7. Si todo salió bien, la transacción se confirma y la pantalla recibe `{ ok: true, value: contacto }`.
8. Si cualquier paso lanza un error (disco lleno, archivo bloqueado, base de solo lectura), la transacción se deshace entera y la pantalla recibe `stage-change-failed` con un mensaje en español, sin ruta ni datos personales.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/shared/rules/stage.ts` (nuevo) | La regla pura: la tabla, `canChangeStage`, `allowedNextStages` e `isContactStage`. No toca la base ni el reloj. |
| `src/shared/rules/index.ts` | Exporta la regla nueva. |
| `src/main/contacts/repository.ts` | `updateContactStage` e `insertStageChange`: las dos consultas parametrizadas. |
| `src/main/contacts/handlers.ts` | `changeContactStageHandler`: valida, consulta la regla y escribe en una transacción. |
| `src/shared/ipc.ts` | Nombre del canal y firma de `changeContactStage` en `AppApi`. |
| `src/preload/index.ts`, `src/main/index.ts` | Conectan el canal entre la interfaz y el proceso principal. |
| `tests/rules-stage.test.ts` (nuevo) | La tabla 6 × 6 × 3 escrita a mano, los mensajes y la prueba del prototipo. |
| `tests/contacts-stage.test.ts` (nuevo) | El canal contra una base temporal: los tres casos de la ficha. |
| `docs/tareas/T-13-…md` | La ficha, con las decisiones aprobadas. |

## 4. Conceptos nuevos

**Máquina de estados.** Algo que siempre está en uno de varios estados fijos y solo puede pasar a otros por caminos permitidos. Un semáforo es una: de verde pasa a amarillo, nunca directo a rojo. La etapa de un contacto también: hay seis estados y una lista de caminos.

**La máquina como tabla de datos, no como `if`.** Se podría escribir con muchos `if (from === 'lead' && to === 'cliente') …`. En cambio, los caminos están en un objeto:

```ts
lead: { contactado: 'manual', negociando: 'manual', perdido: 'manual', cliente: 'conversion' },
```

Se lee: «desde `lead` se puede ir a `contactado` con motivo manual… y a `cliente` solo con motivo conversión». Si un destino no aparece, el camino no existe. Ventajas: la tabla se compara casilla por casilla con la de la ficha, y de la misma tabla sale `allowedNextStages`, la lista de botones que va a mostrar T-15. Si mañana cambia una regla, se cambia en un solo lugar.

**El motivo como permiso.** Cada camino exige **un** motivo. El canal manual nunca puede pasar a alguien a cliente, porque ese camino exige `conversion`, y solo T-19 va a llamar a la regla con ese motivo, después de crear la membresía. Es como una puerta que se abre con una llave específica: tener otra llave no sirve. Gabriel confirmó que es estricto: `conversion` **solo** sirve para pasar a cliente, no para otros movimientos.

**Transacción con dos escrituras.** El cambio de etapa y la fila del historial tienen que ir juntos: si quedara la etapa cambiada sin historial, se perdería la pista de cuándo pasó. Dentro de la transacción, si la segunda escritura falla, la primera se deshace. Las pruebas lo demuestran de tres formas:
- Un `prepare` falso que lanza `SQLITE_FULL` justo en el `INSERT` del historial.
- Un *trigger* de SQLite que aborta el `INSERT` cuando se ejecuta.
- Un *trigger* que aborta el `UPDATE`.

En los tres casos la etapa sigue en `lead` y el historial queda vacío. El orden importa para la prueba: como primero va el `UPDATE`, que falle el `INSERT` demuestra que se deshizo algo que **ya se había escrito**.

**Prototipo y `Object.hasOwn`.** En JavaScript, todo objeto «hereda» de `Object.prototype`. Si alguien agregara ahí una propiedad (`Object.prototype.cliente = 'manual'`), la expresión `tabla.ex_cliente.cliente` la encontraría por herencia y la tabla parecería permitir un camino que no está escrito. A eso se le llama *contaminar el prototipo*. `Object.hasOwn(objeto, clave)` responde solo por las propiedades **propias**, las que se escribieron en ese objeto. Por eso `reasonRequiredFor` la usa antes de leer la tabla.

**Guarda de tipo (`value is ContactStage`).** `isContactStage` no solo devuelve `true` o `false`: le dice a TypeScript «si esto dio true, tratá el valor como `ContactStage`». Así, después del `if`, el código ya no trabaja con `unknown` y el compilador acepta pasarlo a la regla.

## 5. Por qué se hizo así y no de otra forma

| Decisión | Alternativa descartada | Por qué |
|---|---|---|
| Una sola tabla para los tres motivos | Reglas separadas para T-19 y T-29 | Dos listas de caminos se desincronizan. Con una, la verificación compara las 108 combinaciones de una vez. |
| El canal fija el motivo en `manual` | Leer el motivo de la entrada | La interfaz no es de confianza. Si lo eligiera ella, cualquiera podría mandar `conversion` y saltarse la membresía. |
| Un código de error por cada motivo de rechazo | Un único «no permitido» | T-15 necesita decirle al coach **qué** hacer: «convertilo», «cerrá la membresía», «reingresalo como contactado». |
| La fecha se lee antes de la transacción | Leerla adentro | Si el reloj falla, no se abrió nada. Es el mismo patrón que `createContactHandler`. |
| La tabla de las pruebas está escrita a mano | Generarla desde el código | Una prueba que copia el código siempre pasa, aunque el código esté mal. La copia a mano sale de la ficha. |
| Al pasar a perdido, el seguimiento queda como está | Cerrarlo automáticamente | D23 dice que los perdidos no cuentan como atrasados; cerrarlo sería borrar información sin necesidad. |

## 6. Qué podría romperse

1. **Que la pantalla tenga su propia lista de botones.** Si T-15 escribe a mano qué etapas mostrar, se desincroniza de la regla. Tiene que usar `allowedNextStages(from, 'manual')`.
2. **Que T-19 o T-29 no pasen por la regla.** Si la conversión hace su propio `UPDATE` sin llamar a `canChangeStage(..., 'conversion')`, la tabla deja de ser la única fuente de verdad.
3. **Un cambio que cruza la medianoche.** Se guarda la fecha del momento en que empezó. Es razonable, pero conviene saberlo.
4. **`readField` todavía lee por herencia.** El lector de campos de la entrada (de T-11) usa `Reflect.get`, que encuentra propiedades heredadas. Desde la interfaz no se puede aprovechar, porque Electron copia la entrada sin prototipos, y la regla igual fija el motivo en `manual`. T-14 ya lo cambió por `Object.hasOwn` en sus canales; conviene unificarlo cuando se integren las dos.
5. **Los errores de la base no dejan rastro.** El coach ve un mensaje claro, pero la causa (por ejemplo, `SQLITE_FULL`) no queda registrada en ningún lado. Se resuelve en T-47.

## 7. Rompelo vos (predicciones: comprobalas)

Antes de correr cada experimento, anotá qué esperás. Después corré `npx vitest run tests/rules-stage.test.ts tests/contacts-stage.test.ts` y deshacé el cambio.

1. En `STAGE_TRANSITIONS`, agregá `cliente: 'manual'` dentro de `lead`. ¿Cuántas pruebas fallan y cuáles?
2. En `reasonRequiredFor`, cambiá el `Object.hasOwn(...)` por `transitionsFrom[to]` a secas. ¿Qué prueba falla?
3. En el handler, sacá el `.immediate()` y llamá a la transacción directamente (`db.transaction(...)()`). ¿Falla alguna prueba? ¿Por qué sí o por qué no?

## 8. Tres preguntas de autoevaluación

1. Si alguien manda desde la interfaz `{ id: 7, stage: 'cliente', reason: 'conversion' }`, ¿qué pasa y por qué?
2. ¿Qué pasaría si el `UPDATE` de la etapa y el `INSERT` del historial se hicieran fuera de la transacción y falla el `INSERT`?
3. ¿Por qué `allowedNextStages` sale de la misma tabla que `canChangeStage`, en vez de ser una lista aparte?

### Respuestas

1. Se rechaza con `stage-requires-conversion` («Para pasar a cliente hay que convertirlo y crear su membresía») y nada cambia. El canal ignora el `reason` de la entrada y siempre consulta la regla con `manual`; el camino `lead → cliente` exige `conversion`.
2. La etapa quedaría cambiada y sin fila en el historial: el contacto estaría en `negociando` sin registro de cuándo ni desde dónde llegó. Dentro de la transacción, el error deshace el `UPDATE` y el contacto sigue en `lead`.
3. Para que la pantalla nunca ofrezca un botón que la regla después rechaza. Si fueran dos listas, alguien podría actualizar una y olvidarse de la otra.

## Guion para explicarlo antes del merge

1. Este PR agrega la regla de qué cambios de etapa se permiten y el canal que mueve a un contacto, guardando el cambio en el historial. Todavía no tiene pantalla; la usa T-15.
2. La regla es una tabla: para cada etapa de origen dice a qué etapas se puede ir y con qué motivo. Hay tres motivos: manual, conversión y cierre de membresía.
3. El canal siempre usa el motivo manual. Por eso, por este canal nadie pasa a cliente: ese camino exige conversión, que solo va a usar T-19 después de crear la membresía. Tampoco se pasa de cliente a ex cliente, que exige cierre de membresía (T-29).
4. Decidí que a perdido solo se pasa desde lead, contactado o negociando, y que perdidos y ex clientes vuelven solo como contactado o negociando (D10).
5. El cambio de etapa y la fila del historial van en una sola transacción. Si falla la segunda escritura, la primera se deshace; las pruebas lo simulan con disco lleno y con un trigger.
6. El verificador independiente armó su propia tabla desde la ficha y coincidió al 100 % en las 108 combinaciones. Encontró que la tabla se podía leer por herencia del prototipo, y se corrigió con `Object.hasOwn`.
7. Acepté el tamaño de unas 750 líneas porque solo unas 133 son código; el resto son las pruebas de cada combinación y de cada criterio.
