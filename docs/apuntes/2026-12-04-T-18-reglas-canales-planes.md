# Apuntes — T-18: reglas y canales de planes

Fecha: 2026-12-04 · PR #40 · ficha en [docs/tareas/T-18-reglas-canales-planes.md](../tareas/T-18-reglas-canales-planes.md)

Aquí solo va lo nuevo. Cómo viaja un canal de la interfaz al proceso principal, `Result` y `readOwnField` están en [T-08](2026-12-01-t08-canales-contactos.md) y [T-11](2026-12-02-T-11-reglas-canales-contacto.md). La tabla `plans`, `COLLATE NOCASE` y el tope de montos, en [T-17](2026-12-04-T-17-migracion-3-planes-membresias-cobros.md).

## 1. Qué se construyó

- El proceso principal ya sabe crear, editar, listar, desactivar y reactivar los planes del coach (por ejemplo, «Mensual» a ₡25 000). Todavía no hay pantalla: llega en T-20.
- La app no deja crear dos planes que el coach vería como el mismo nombre: «Básico», «BÁSICO», «Basico» o «Básico» con espacios de más.
- Un plan nunca se borra: se desactiva y se puede reactivar. Cambiar su precio no cambia el de las membresías que ya existen.

## 2. El flujo: el coach crea el plan «Básico»

1. La pantalla (T-20) llama a `window.api.createPlan({ name: ' Básico ', amountCents: 2500000, currency: 'CRC' })`.
2. El preload lo manda por el canal `plans:create` y el proceso principal llama a `createPlanHandler`.
3. `validatePlanInput` revisa todo **antes** de tocar la base:
   - El nombre se recorta con `trimBorderBlanks` y se normaliza a NFC (concepto abajo).
   - Si su clave queda vacía, es `plan-name-empty`. Si pasa de 60 letras, es `plan-name-too-long`. Si lleva caracteres de control, es `plan-name-invalid-characters`.
   - El precio pasa por `parseMoney` (T-16).
   - Si fallan el nombre y el precio, devuelve los dos errores juntos, para que la pantalla los muestre a la vez.
4. Se abre una transacción `.immediate()`. Dentro, `nameIsTaken` lee los nombres de **todos** los planes (activos y desactivados), calcula la clave de cada uno con `planNameKey` y la compara con la del nombre nuevo. Si coincide, devuelve `duplicate-plan-name` y no guarda.
5. Si no coincide, `insertPlan` guarda con `created_on` = hoy y devuelve la fila con `RETURNING`.
6. Si la base falla (disco lleno, archivo bloqueado o de solo lectura), el `catch` devuelve `plan-save-failed`. Si falla por la restricción `UNIQUE` de la base, devuelve `duplicate-plan-name`: el coach ve el mismo mensaje venga de donde venga el choque.

Editar es igual, excluyendo al propio plan de la comparación. Desactivar y reactivar comparten `changeActivation`: si el plan ya está como se pide, devuelve el plan sin escribir.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/shared/rules/plan.ts` | `validatePlanName`, `validatePlanInput` y `planNameKey`: reglas puras, sin base |
| `src/shared/plan.ts` | El tipo `Plan` y el error `duplicate-plan-name` |
| `src/main/plans/repository.ts` | Las consultas SQL (parametrizadas) y el orden de la lista |
| `src/main/plans/handlers.ts` | Los cinco manejadores: validan, abren la transacción y traducen errores |
| `src/shared/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts` | Registran los cinco canales `plans:*` |
| `src/shared/rules/membership.ts` | El mensaje del día usa `MEMBERSHIP_DAY_MAX` en lugar de «31» escrito a mano |
| `tests/rules-plan.test.ts`, `tests/plans-handlers.test.ts` | Reglas (nombres, claves y precios) y manejadores contra una base real |

## 4. Conceptos nuevos

**Una misma letra, varias formas de escribirla.** En Unicode, «á» se puede guardar como **un** carácter (U+00E1) o como **dos**: la «a» y una tilde suelta que se le pega (U+0301). En pantalla se ven idénticos, pero para la computadora son textos distintos. Si alguien pega un nombre desde otra app, puede llegar de la segunda forma.

**Normalizar (NFC, NFD, NFKD).** `texto.normalize(...)` reescribe el texto en una forma estándar:
- **NFC** junta la letra y la tilde en un solo carácter. Se usa **para guardar**: así «Básico» siempre se guarda igual, y el límite de 60 cuenta letras visibles, no tildes sueltas.
- **NFD** hace lo contrario: separa la letra de la tilde. Sirve para *quitar* tildes. Después de separar, se borran las marcas con `\p{M}`.
- **NFKD** es NFD, y además pasa las «variantes de compatibilidad» a su forma simple: la letra ancha «Ｍ» pasa a «M», la ligadura «ﬁ» a «fi», el superíndice «²» a «2» y «™» a «TM».

**Clave normalizada.** No se compara el nombre tal cual, sino una **clave** que se calcula a partir de él. `planNameKey` aplica NFKD y quita las tildes, quita los invisibles (como el espacio de ancho cero), pasa a minúsculas en español, reduce los espacios seguidos a uno y recorta los extremos. Ejemplos: «  BÁSICO », «Basico» y «Básico» dan todos `basico`. Dos nombres son «el mismo» si su clave es igual. **Lo que se guarda es el nombre (en NFC); la clave solo se usa para comparar.**

**Por qué la clave va en el proceso principal y no en la base.** En T-17 viste que `COLLATE NOCASE` solo ignora mayúsculas en letras del inglés. SQLite no trae las reglas de Unicode, y la base no puede calcular `planNameKey`. Como hay un solo usuario y la comparación se hace dentro de una transacción `.immediate()`, nadie puede guardar otro plan entre la lectura y la escritura. La restricción `UNIQUE` de la base queda como segunda barrera.

**Operación idempotente.** Una operación es idempotente si hacerla dos veces deja todo igual que hacerla una. Desactivar un plan ya desactivado devuelve el plan **sin cambiar la fecha original**. Por eso un doble clic en la pantalla no reescribe la historia. Como no escribe nada, también responde bien con la base en solo lectura.

**Ordenar con `Intl.Collator`.** `ORDER BY name` en SQLite ordena por código de carácter, y «Árbol» quedaría después de «zeta». `new Intl.Collator('es', { sensitivity: 'base' })` ordena como un diccionario en español: «Alfa, Árbol, nube, Ñandú, zeta». Por eso la lista se ordena en JavaScript: primero los activos, después por nombre y por último por id.

## 5. Por qué se hizo así y no de otra forma

- **Ningún plan se borra (decisión 1).** D24 solo exigía no borrar los usados. Una sola regla («todos se desactivan») evita borrar datos y no obliga a contar membresías.
- **El nombre repetido es error, no aviso.** El teléfono repetido de un contacto se puede confirmar (familia que comparte número), pero dos planes con el mismo nombre confundirían al convertir a cliente (T-19).
- **NFKD aunque haga chocar «Nº 1» con «No 1» (decisiones 10 y 14).** Es preferible un aviso de repetido de vez en cuando a dos planes que se ven iguales en la lista y llevan a elegir mal.
- **Los límites conocidos no se arreglan (decisión 14).** Un relleno coreano que se ve como espacio, un salto de línea Unicode interno y las letras de otros alfabetos parecidas a las latinas solo entran si alguien pega caracteres a propósito. Seguir afinando Unicode no protege dinero ni datos.
- **El canal recibe la moneda (decisión 6).** No se esconde un «CRC» por omisión. La pantalla manda lo que el coach eligió y `parseMoney` lo valida.
- **Un solo PR de unas 800 líneas (decisión 13).** El 60 % son pruebas de cada criterio.

## 6. Qué podría romperse

- **Contactos tiene el mismo hueco:** un nombre de solo marcas invisibles se guarda. Queda como T-59.
- **Si la lista de invisibles de `planNameKey` y la de `trimBorderBlanks` se separan,** un nombre podría ser «vacío» para una y no para la otra. Las dos están escritas a mano.
- **Comparar contra todos los nombres en memoria** crece con la cantidad de planes. Con decenas no importa; con miles habría que guardar la clave en una columna con índice.
- **Renombrar un plan con membresías** cambia el nombre que muestran las membresías viejas (decisión 4). El precio no cambia (D7).
- **La pantalla (T-20) tiene que convertir colones a céntimos.** Si manda `25000` pensando en colones, el plan queda en ₡250.

## 7. Tres preguntas de autoevaluación

1. Existe el plan «Básico», desactivado. El coach intenta crear «BASICO ». ¿Qué responde el canal y qué le conviene hacer al coach?
2. ¿Por qué se guarda el nombre en NFC y en cambio la clave usa NFKD? ¿Qué pasaría si se guardara la clave?
3. El coach hace doble clic en «Desactivar»: el primer clic fue el 4 de diciembre y el segundo llega con fecha 5. ¿Qué fecha queda y por qué?

### Respuestas

1. `duplicate-plan-name`. La clave de los dos es `basico`, y la comparación incluye los planes desactivados. El mensaje le sugiere reactivar «Básico» o elegir otro nombre.
2. NFC conserva lo que el coach escribió (tildes, mayúsculas, «Nº»), solo unificando cómo se codifica, y es lo que se muestra. NFKD y el resto de la clave borran información (tildes, mayúsculas, el «º»): sirven para comparar, no para mostrar. Si se guardara la clave, el plan aparecería como «basico».
3. Queda el 4 de diciembre. `changeActivation` ve que el plan ya está desactivado y lo devuelve sin escribir: la operación es idempotente.
