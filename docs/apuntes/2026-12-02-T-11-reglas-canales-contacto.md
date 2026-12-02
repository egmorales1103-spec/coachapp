# Apuntes — T-11: reglas y canales de contacto

PR #16 (regla del teléfono, del origen y de la entrada) y PR #20 (canales para crear, editar y ver un contacto). Este apunte no repite lo que ya explicaron T-07 y T-08 (`Result`, `ipcMain.handle`, el preload y por qué se valida en el proceso principal).

## 1. Qué se construyó

El coach puede guardar un contacto con nombre, teléfono y origen, editarlo y abrir uno solo.
La app escribe siempre el teléfono de la misma forma, aunque el coach lo escriba de cualquier manera (`8888-8888` → `+50688888888`).
Si el teléfono ya es de otro contacto, la app avisa y solo guarda si el coach confirma.

## 2. El flujo: crear un contacto con teléfono

1. La pantalla llama a `window.api.createContact({ name: 'Ana', phone: '8888-8888', origin: 'instagram' })`.
2. El preload manda eso por el canal `contacts:create`. El objeto llega al proceso principal copiado por *structured clone*, sin prototipo ni getters.
3. `createContactHandler` llama a `validateContactInput`, que valida en este orden:
   - el nombre, con `validateContactName` (T-07);
   - el teléfono, con `normalizePhone`, que devuelve `+50688888888`;
   - el origen, con `validateOrigin`.

   El primer error que aparece se devuelve como `Result` con `ok: false`, y no se toca la base.
4. Se abre una transacción `immediate`. Adentro:
   - Si hay teléfono y `confirmDuplicate` no es exactamente `true`, busca otro contacto con ese teléfono (`findFirstOtherContactWithPhone`).
   - Si lo encuentra, devuelve `duplicate-phone` con `existingContactId` y no guarda.
   - Si no lo encuentra, inserta el contacto con etapa `lead` y la fecha de hoy.
5. Si la base falla (disco lleno, solo lectura, archivo bloqueado), el `catch` devuelve `contact-save-failed` con un mensaje general. El contacto queda como estaba.
6. La pantalla recibe el `Result`. Con `isDuplicatePhoneError(error)` sabe que tiene que preguntar «¿guardar igual?». Si el coach dice que sí, repite la llamada con `confirmDuplicate: true`.

Editar (`contacts:update`) sigue el mismo camino, con tres diferencias:
- Primero valida el `id` y busca el contacto.
- Solo avisa si el teléfono **cambió** y es de **otro** contacto.
- El `UPDATE` escribe únicamente `name`, `phone` y `origin`.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/shared/rules/contact.ts` | Reglas puras:<br>• `normalizePhone`, `validateOrigin` y `validateContactInput`.<br>• La lista `CONTACT_ORIGINS`.<br>• Los largos máximos de la entrada. |
| `src/shared/contact.ts` | El tipo `Contact`, que ahora trae `phone` y `origin`.<br>El error `DuplicatePhoneError` y la función `isDuplicatePhoneError`. |
| `src/shared/ipc.ts` | Canales `contacts:update` y `contacts:get`.<br>Tipo `ContactDraft` para la entrada. |
| `src/main/contacts/repository.ts` | Consultas parametrizadas: insertar, actualizar, buscar por `id` y buscar duplicados. |
| `src/main/contacts/handlers.ts` | Manejadores: validan, abren la transacción y traducen los fallos de la base a mensajes claros. |
| `src/main/index.ts`, `src/preload/index.ts` | Registran los dos canales nuevos. |
| `tests/rules-contact.test.ts` | Tablas de teléfonos válidos e inválidos, límites de largo y la prueba de que las dos listas de orígenes coinciden. |
| `tests/contacts-handlers.test.ts`, `tests/contacts-repository.test.ts` | Un caso por criterio de la ficha, incluidos la base de solo lectura y el disco lleno. |

## 4. Conceptos nuevos

**Normalización (forma canónica).** El mismo dato se puede escribir de muchas formas: `8888 8888`, `(8888) 8888`, `00506 8888-8888`. Normalizar es convertirlas todas en **una sola** forma, llamada canónica, antes de guardar. Aquí la forma canónica es `+` y dígitos (formato E.164). Sin eso, buscar duplicados fallaría: `8888 8888` y `+50688888888` parecerían teléfonos distintos.

Una buena normalización es **idempotente**: normalizar algo ya normalizado lo deja igual (`normalizePhone('+50688888888')` da `'+50688888888'`). Por eso al editar se puede comparar el teléfono nuevo con el guardado sin miedo.

**Clases Unicode en expresiones regulares (`\p{...}` con la bandera `u`).** Un «espacio» no es solo el de la barra espaciadora. Hay otros:
- el espacio de no separación (NBSP);
- el espacio fino;
- marcas invisibles que WhatsApp mete al copiar un número.

`\p{White_Space}` reconoce todos los blancos, `\p{Pd}` todos los guiones y `\p{Cf}` los caracteres invisibles de formato. Sin la bandera `u`, JavaScript no entiende `\p{...}`. La regla quita esos separadores y después exige que quede solo `+` y dígitos ASCII (`[0-9]`). Así, dígitos árabes como `٨` no se cuelan aunque «parezcan» números.

**Retroceso cuadrático en una regex (y por qué un largo máximo lo arregla).** La regex `^X+|X+$` con la bandera `g`, usada para recortar blancos, tiene un problema con textos como `'8' + 80 000 espacios + '8'`:
- El motor intenta, desde cada posición, recorrer todos los blancos que siguen, y al final no encuentra el fin del texto.
- Eso son unas 80 000 × 80 000 / 2 comparaciones, unos 8 segundos.
- Mientras tanto, el proceso principal está congelado.

La solución elegida fue rechazar la entrada por su largo (`input.length`, que no recorre el texto) **antes** de usar cualquier regex: 50 caracteres para el teléfono y 500 para el nombre. Con eso, el peor caso queda acotado y es instantáneo.

**Confirmación en dos pasos.** La ficha dice que la app «avisa», no que «prohíbe»: dos personas pueden compartir un teléfono familiar. Por eso:
1. Primera llamada: si hay un duplicado, el canal responde `ok: false` con `duplicate-phone` y **no guarda**.
2. La pantalla pregunta y, si el coach confirma, repite la llamada con `confirmDuplicate: true`.

Solo el booleano `true` sirve (`=== true`): `'true'`, `1` o `{}` no saltan el aviso. Así un error del programa que mande un valor «verdadero» por casualidad no se salta la pregunta.

**Un subtipo de error y una guarda de tipo.** `RuleError` es `{ code, message }`. El duplicado necesita además el `id` del contacto que ya existe, para que la pantalla pueda ofrecer «ver el contacto existente». Se define:

```ts
interface DuplicatePhoneError extends RuleError {
  code: 'duplicate-phone';
  existingContactId: number;
}
const isDuplicatePhoneError = (error: RuleError): error is DuplicatePhoneError => …
```

`error is DuplicatePhoneError` es una **guarda de tipo**: después de `if (isDuplicatePhoneError(error))`, TypeScript sabe que `error.existingContactId` existe. Los demás errores no cambian de forma.

**Carrera entre revisar y guardar, y `BEGIN IMMEDIATE`.** Revisar «¿existe este teléfono?» y después insertar son dos pasos. Si otra conexión guarda el mismo teléfono **entre** los dos, se cuela un duplicado sin aviso. Este error clásico se llama *time-of-check to time-of-use*.

La solución es hacer los dos pasos dentro de una transacción. En SQLite hay dos formas:
- **Transacción normal** (*deferred*): pide el permiso de escritura recién al escribir, así que la lectura podría quedar vieja.
- **`immediate`**: pide el permiso de escritura **antes** de leer, así que nadie más puede escribir hasta que termine.

Con better-sqlite3 se escribe `db.transaction(fn).immediate()`. Hoy la app tiene una sola conexión, pero la regla queda bien aunque eso cambie, y el verificador lo comprobó con dos conexiones.

## 5. Por qué se hizo así

- **La regla del teléfono vive en `shared`, no en `main`.** Es una función pura, sin base ni disco. La pantalla de T-12 puede usarla para avisar mientras el coach escribe, y el recordatorio de WhatsApp (T-32) usará la misma función. Con dos versiones, la app podría aceptar un teléfono que después el recordatorio rechaza.
- **La lista de orígenes está copiada, no importada de la migración 002.** Una migración ya aplicada queda congelada. Si `shared` cambiara la lista y la migración la importara, la migración 002 cambiaría sin que nadie lo note. Una prueba verifica que las dos listas coincidan hoy.
- **`+506` exige exactamente 8 dígitos.** E.164 permite de 8 a 15, pero un número de Costa Rica incompleto pasaría la regla y fallaría en WhatsApp. Tiene su propio código, `phone-invalid-local-length`, para que la pantalla muestre un aviso específico.
- **`50688888888` sin `+` es error.** El código de país solo se reconoce con `+` o `00`. Si no, «8 dígitos = local» y «11 dígitos = con código» competirían, y algún caso quedaría ambiguo.
- **La barra se rechaza y el punto se acepta.** `8888 8888 / 7777 7777` suelen ser dos teléfonos; aceptar la barra los uniría en uno válido pero equivocado. `8888.8888` es una forma común de escribir uno solo.
- **Al editar, solo se avisa si el teléfono cambió.** Si ya se confirmó un teléfono compartido, avisar cada vez que se corrige un nombre sería molesto.
- **Sin índice sobre `phone`.** Un índice necesita una migración, que requiere aprobación. Con pocos miles de contactos, recorrer la tabla no se nota.

## 6. Qué podría romperse

- **Teléfonos guardados con otra regla.** Si mañana cambia la normalización, los teléfonos viejos quedan en el formato anterior y la búsqueda de duplicados no los reconoce. Cambiarla exige una migración que renormalice.
- **Pantallas que no usen `isDuplicatePhoneError`.** Si T-12 muestra el mensaje y no ofrece «guardar igual», el coach no puede crear contactos con teléfono compartido.
- **La lista de orígenes.** Si alguien agrega un origen en `shared` sin una migración nueva, la base lo rechaza por su `CHECK`. La prueba de sincronía falla antes, y ese es su propósito.
- **Muchos contactos.** Sin índice, cada guardado con teléfono recorre toda la tabla. Con decenas de miles podría notarse.
- **Llamadas directas desde `main`, sin IPC.** Un objeto con prototipo o getters raros podría saltarse el aviso o lanzar una excepción. Por IPC no puede pasar, porque structured clone los elimina.

## 7. Preguntas de autoevaluación

1. Si el coach guarda a Ana con `8888 8888` y después a Beto con `00506 8888-8888`, ¿qué responde `contacts:create` la segunda vez, y por qué la comparación funciona aunque los textos sean distintos?
2. ¿Por qué no alcanza con revisar el duplicado y después insertar, cada cosa por su lado? ¿Qué agrega `.immediate()`?
3. Antes de T-11, ¿por qué `'8' + 80 000 espacios + '8'` congelaba la app, y por qué un `if (input.length > 50)` lo resuelve?

### Respuestas

1. Responde `ok: false` con `duplicate-phone` y el `existingContactId` de Ana, sin guardar. Las dos entradas se normalizan antes de comparar: los separadores se quitan, `00` se convierte en `+`, y los 8 dígitos sueltos de Ana reciben `+506`. Las dos quedan como `+50688888888`. Si el coach confirma, la pantalla repite la llamada con `confirmDuplicate: true` y Beto se guarda.
2. Entre la revisión y el guardado, otra conexión podría guardar el mismo teléfono, y el duplicado se colaría sin aviso. Dentro de una transacción `immediate`, el permiso de escritura se toma **antes** de leer: nadie más puede escribir hasta que la transacción termine, así que lo que se leyó sigue siendo cierto al guardar.
3. La regex que recorta blancos (`^X+|X+$` con `g`) reintenta desde cada posición y recorre todos los blancos que siguen, lo que da un trabajo cuadrático. Unos 8 segundos en el proceso principal congelan la ventana. `input.length` es un número que el texto ya tiene guardado, así que consultarlo no recorre nada. Rechazar lo largo antes de la regex deja el peor caso en 50 caracteres, que se procesan al instante.
