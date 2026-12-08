# Apuntes — T-24: generar al abrir los cobros que falten

Fecha: 2026-12-08 · PR #56 (integrado el 8 dic 2026) · ficha en [docs/tareas/T-24-generar-cobros-al-abrir.md](../tareas/T-24-generar-cobros-al-abrir.md)

Aquí solo va lo nuevo. `generateCharges`, la ventana de 7 días y el día 31, en [T-16](2026-11-26-T-16-reglas-dinero-calendario.md). La restricción «un cobro por membresía y periodo» y por qué no se usa `INSERT OR REPLACE`, en [T-17](2026-12-04-T-17-migracion-3-planes-membresias-cobros.md). Que una transacción solo se deshace si se lanza un error, en [T-19](2026-12-04-T-19-convertir-a-cliente.md). La tabla `app_state` de una sola fila, en [T-23](2026-12-07-T-23-migracion-4-pagos-anulaciones-cierre.md).

## 1. Qué se construyó

- Cada vez que se abre la app, se crean solos los cobros que tocan de todas las membresías activas, también los de los meses en que la app no se abrió.
- Abrir varias veces el mismo día no crea nada de más. Si la fecha de la computadora es anterior a la última apertura, no se crea nada.
- Si algo sale mal, no se guarda nada a medias y la app abre igual; se intenta de nuevo la próxima vez. El aviso en pantalla llega con T-25.

## 2. El flujo: el coach abre la app el 8 de enero, después de un mes sin abrirla

Ana tiene una membresía desde el 15 de septiembre y cobros de septiembre a diciembre. La última apertura fue el 8 de diciembre.

1. `src/main/index.ts` abre la base y, **antes** de registrar los canales y crear la ventana, llama a `generateChargesOnStartup(db)`. Así la primera pantalla ya ve los cobros nuevos.
2. `generateMissingCharges` lee «hoy» con `readToday(localToday)`: `2027-01-08`, en fecha local de Windows. Si no se puede leer, devuelve un informe `failed`.
3. Abre **una** transacción `.immediate()` para todas las membresías.
4. Lee `app_state.last_seen_on` (`2026-12-08`) y lo valida con `parseIsoDate`. Si fuera basura, devuelve `failed`: no lo toma como vacío, porque vacío significa «primera vez» y generaría sin control del reloj.
5. Compara: hoy (`2027-01-08`) no es anterior a la última apertura, así que sigue. Si lo fuera, devolvería `clock-behind` **sin escribir nada**.
6. Lee las membresías activas (`closed_on IS NULL`) y, en una sola consulta, **todos** los periodos que ya tienen cobro, pagados y anulados incluidos.
7. Para cada membresía arma los términos con `validateMembership`. Si no son válidos (por ejemplo, un día 0), la anota en `skipped` con el motivo y **sigue con la siguiente**, sin haber escrito nada de esa.
8. Llama a `generateCharges(términos, periodos de Ana, hoy, última apertura)`. Devuelve un solo cobro: enero, que vence el 15 y se genera desde el 8.
9. Lo inserta con `insertCharge` (un `INSERT` simple) con `created_on` = hoy.
10. Al terminar todas, escribe `last_seen_on = 2027-01-08` y la transacción se confirma: los cobros y la fecha quedan juntos.
11. Devuelve el informe (`generated`, con un cobro para la membresía de Ana) y lo guarda en memoria para T-25.
12. Si en cualquier paso la base falla (archivo bloqueado, disco lleno), se lanza un error, se deshace todo, y el `catch` devuelve `failed` con el código de SQLite (`SQLITE_BUSY`, `SQLITE_FULL`). La app abre igual.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/main/charge-generation/generate.ts` | La generación, el informe y lo que se guarda al abrir (`generateChargesOnStartup`, `latestChargeGenerationReport`) |
| `src/main/charge-generation/repository.ts` | Consultas parametrizadas: leer y escribir `last_seen_on`, membresías activas y periodos ya cobrados |
| `src/main/clock.ts` | Recibió `readToday`, que antes era privada de `memberships/handlers.ts`; al integrar T-26 pasó a `src/main/handler-input.ts` |
| `src/main/memberships/handlers.ts` | Importa `readToday` en vez de tener su copia |
| `src/shared/rules/billing.ts` | El texto del aviso de reloj pasa a la constante `CLOCK_BEHIND_WARNING`; la lógica no cambia |
| `src/main/index.ts` | Una línea: generar al abrir, antes de los canales y la ventana |
| `tests/charge-generation.test.ts` | 27 pruebas: meses sin abrir, día 31, reloj, membresías incompletas, bloqueo, disco lleno y falla a mitad |

## 4. Conceptos nuevos

**Idempotencia en dos capas.** «Abrir dos veces no duplica» se cumple por dos razones independientes. La primera es el **cálculo**: `generateCharges` recibe los periodos que ya existen y solo devuelve los que faltan; la segunda vez no falta ninguno. La segunda es la **red de seguridad**: si un error de código igual intentara insertar un periodo repetido, la restricción única de la base lo rechaza, se lanza un error y se deshace todo. La primera capa hace que funcione; la segunda hace que, si la primera falla, el error sea visible y no un cobro doble. Por eso se usa `INSERT` simple: `INSERT OR IGNORE` taparía el error de la primera capa sin avisar.

**Una fecha que solo avanza.** `last_seen_on` funciona como una marca de agua: dice «hasta aquí ya revisé». Solo se escribe cuando la generación salió bien, y nunca hacia atrás: con el reloj atrasado no se toca. Sirve para detectar un reloj atrasado (D20): si hoy es anterior a la marca, la computadora miente o alguien cambió la fecha, y lo seguro es no crear nada. La contracara: si un día el reloj estuvo **adelantado** (por ejemplo, en 2030), la marca queda en 2030 y desde entonces todas las aperturas se toman como «reloj atrasado». Es el riesgo aceptado de la decisión 5.

**Omitir sin romper la transacción.** Hay una sola transacción para todas las membresías, pero una membresía mala no la tumba. El truco es **decidir antes de escribir**: `validateMembership` corre antes de insertar los cobros de esa membresía, y si falla se hace `continue`, no se lanza un error. Es la misma regla de T-19 (las fallas de negocio van antes de la primera escritura) aplicada dentro de un ciclo: lo que es un dato malo se salta; lo que es una falla de la base se lanza y deshace todo.

**No confiar ni en la propia base.** El repositorio lee el inicio, el día, el precio y la moneda como `unknown`, no como `string` o `number`. Los `CHECK` de la base ya los cuidan, pero una base vieja, restaurada o tocada a mano podría traer algo raro. Leerlos como `unknown` obliga a pasarlos por `validateMembership`, que es justo lo que D26 llama «membresía incompleta». Un *cast* de TypeScript (`as number`) no revisa nada en tiempo de ejecución: solo le promete al compilador algo que nadie comprobó.

**Un arranque que nunca se cae.** `generateChargesOnStartup` no lanza nunca: todo termina en un informe. La decisión 2 lo pidió así, porque un archivo bloqueado un rato no debería dejar al coach sin app. Pero «no lanzar» no es lo mismo que «silenciar»: el `catch` guarda el código del error en el informe (`errorCode`) y T-25 lo muestra. Un `catch` vacío está prohibido justamente porque haría desaparecer el problema.

**Saber dónde falló.** El verificador encontró que `readToday` estaba fuera del `try`: si leer la fecha lanzaba, la excepción se escapaba y la app no abría. Al moverla adentro apareció otro problema: el `catch` necesita saber si ya tenía la fecha para ponerla en el informe. La solución es una variable declarada **antes** del `try` (`let todayDate = null`) que se llena apenas se lee la fecha. Si el `catch` la encuentra vacía, la falla fue al leer «hoy»; si no, fue en la transacción.

**Probar «otro día» sin tocar el reloj de Windows.** Para la prueba manual con Playwright se lanzó la app real con un arranque que reemplaza `Date` **solo en el proceso principal** por uno corrido N días. `localToday()` crea un `new Date()` sin argumentos, así que ve el día corrido; el resto de Windows no se entera. Con eso se recorrieron siete aperturas (hoy, hoy, hoy, +1 mes, hoy, +1 mes, +2 meses) sobre una carpeta de datos temporal.

## 5. Por qué se hizo así y no de otra forma

- **Un módulo aparte, `charge-generation` (decisión 1).** T-26 iba en paralelo en `charges`; separados, no se pisaron los archivos.
- **La app abre igual si falla (decisión 2).** Frenar el arranque es más seguro en teoría, pero deja al coach sin app por un bloqueo pasajero. Se reintenta en la próxima apertura, y con T-25, a cada cambio de día.
- **T-24 no muestra nada (decisión 3).** El informe queda en memoria; el canal y el aviso son de T-25. Así T-24 no tocó `ipc.ts` ni `preload`, que T-26 sí tocaba.
- **Una sola transacción (decisión 4).** Los cobros de un día y la marca de agua avanzan juntos o no avanzan. Con una por membresía, un corte a mitad dejaría unas membresías generadas y la fecha sin actualizar.
- **La generación corre también con datos ficticios (decisión 6).** Es justo donde se quiere ver el flujo con datos de prueba.
- **`CLOCK_BEHIND_WARNING` como constante.** Si no hay ninguna membresía activa, `generateCharges` nunca se llama, pero igual hay que frenar con el reloj atrasado. La generación revisa primero y usa el mismo texto que la regla.

## 6. Qué podría romperse

- **El reloj que estuvo adelantado** deja la app sin generar hasta que la fecha real alcance a la marca (decisión 5, riesgo aceptado). El aviso de T-25 tiene que mostrar la fecha de la última apertura para que se entienda.
- **Que alguien cambie el `INSERT` por `INSERT OR IGNORE`** «para que no falle»: un error de cálculo dejaría de verse.
- **Que alguien filtre los periodos por `voided_on IS NULL`** «para traer solo los vigentes»: un cobro anulado volvería a generarse, contra D27.
- **Que se use `toISOString()` para «hoy».** De noche en Costa Rica da el día siguiente (UTC); hay que usar `localToday`.
- **Cuando llegue T-29 (cerrar),** los cobros hasta el cierre los genera T-29 al cerrar: esta generación ya no mira las cerradas.
- **Otra `readToday` en seguimientos.** Al integrar T-26, `readToday` quedó en un solo lugar (`src/main/handler-input.ts`), pero `follow-ups/handlers.ts` tiene su propia versión con otro código (`clock-invalid`). Se unifica en T-63.

## 7. Tres preguntas de autoevaluación

1. La app se abrió por última vez el 10 de marzo. Hoy la computadora dice 9 de marzo. ¿Qué pasa con los cobros y con `last_seen_on`? ¿Y si mañana la computadora dice 11 de marzo?
2. Hay tres membresías activas. La segunda tiene el día guardado como `0`. Al insertar el segundo cobro de la tercera, el disco se llena. ¿Qué queda guardado de cada membresía?
3. ¿Por qué `last_seen_on` con un valor ilegible da `failed`, en vez de tratarse como vacío y generar igual?

### Respuestas

1. El 9 de marzo no se crea ningún cobro y `last_seen_on` sigue en el 10: la generación ve un reloj atrasado y no escribe nada. El 11 de marzo hoy ya no es anterior a la marca, así que se generan los cobros que tocan (también los que habrían tocado el 9) y la marca pasa al 11.
2. Nada de ninguna. La segunda se omitió antes de escribir, sin romper la transacción. La primera sí había insertado sus cobros, pero el disco lleno lanza un error y la transacción deshace todo, también lo de la primera. `last_seen_on` no cambia y se reintenta en la próxima apertura.
3. Porque vacío significa «primera apertura» y, en ese caso, no se revisa el reloj. Si un valor dañado se tomara como vacío, una computadora con la fecha atrasada podría generar sin control. Ante la duda, lo seguro es no crear cobros y avisar.
