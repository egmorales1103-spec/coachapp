# Apuntes — T-08: canales para crear y listar contactos

Fecha: 2026-12-01 · rama `feat/canales-contactos` (apilada sobre `feat/migracion-1-contactos`) · commits `d050da4` y `a805c9e` · ficha en [docs/tareas/T-08-canales-crear-listar-contactos.md](../tareas/T-08-canales-crear-listar-contactos.md)

Aquí solo va lo nuevo. La analogía del restaurante, `contextIsolation`, `sandbox` y el canal `system:status` ya están en [T-02](2026-11-24-T-02-pr1-paso-cero.md); las migraciones, en [T-05](2026-11-24-T-05-migraciones-al-abrir.md).

## 1. Qué se construyó

- Dos canales para que la pantalla pueda pedir «crear un contacto» y «listar los contactos»: `contacts:create` y `contacts:list`.
- Todo lo que revisa o guarda datos ocurre en el proceso principal; la pantalla solo pide y recibe una respuesta con forma fija.
- Esa forma fija de respuesta (`Result<T>`) es el contrato que copiarán todas las tareas con canal que vengan después.

## 2. El flujo: crear un contacto, paso a paso

Hoy no hay pantalla (llega con T-09), así que el punto de partida es la consola de DevTools: `await window.api.createContact({ name: 'Ana Pérez' })`.

1. `src/preload/index.ts` expone `createContact`, que hace `ipcRenderer.invoke('contacts:create', input)`. Es un mensaje al proceso principal; la pantalla no toca la base.
2. En `src/main/index.ts`, `ipcMain.handle('contacts:create', ...)` recibe la entrada como `unknown` y llama a `createContactHandler(db, input)`.
3. `createContactHandler` (`src/main/contacts/handlers.ts`) entra a un `try`. Dentro lee `name` de la entrada (solo si es un objeto) con `Reflect.get`.
4. Valida el nombre con `validateContactName` (reglas de T-07). Si no es válido, devuelve ese mismo `Result` con `ok: false` y no se toca la base.
5. Si es válido, llama a `today()`, que por defecto es `localToday()` (`src/main/clock.ts`): la fecha de hoy según el reloj del equipo, no la UTC.
6. `insertContact` (`src/main/contacts/repository.ts`) ejecuta un `INSERT` con dos parámetros (`?`): el nombre y la fecha. La etapa `'lead'` está escrita en el propio SQL. Con `RETURNING` la base devuelve la fila creada, con su `id`.
7. El manejador responde `{ ok: true, value: { id, name, stage: 'lead', created_on } }`.
8. Electron copia esa respuesta de vuelta a la pantalla y la promesa de `invoke` se resuelve con ella.
9. Si en cualquier punto del `try` algo lanza una excepción (disco lleno, base de solo lectura, el reloj, un getter malicioso), el `catch` devuelve `ok: false` con el código `contact-save-failed` y el mensaje «No se pudo guardar el contacto. Revisá que haya espacio en el disco e intentá de nuevo.».

Listar es más corto: `contacts:list` → `listContactsHandler` → `listContacts` (un `SELECT` sin entrada del usuario) → `{ ok: true, value: [...] }`. Con la base vacía devuelve `ok: true` y lista vacía. Si algo lanza, devuelve `ok: false` con `contact-list-failed` y «No se pudieron cargar los contactos. Intentá de nuevo.».

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/shared/ipc.ts` | Agrega los nombres de canal `contacts:create` y `contacts:list` y los métodos `createContact` y `listContacts` de `AppApi`, ambos con `Promise<Result<...>>`. |
| `src/preload/index.ts` | Conecta cada método de `AppApi` con su canal mediante `ipcRenderer.invoke`. |
| `src/main/index.ts` | Registra los dos canales con `ipcMain.handle` y delega todo en los manejadores. |
| `src/main/contacts/handlers.ts` | Valida, llama al repositorio y convierte cualquier excepción en un `Result` genérico. |
| `src/main/contacts/repository.ts` | Las dos consultas SQL (insertar y listar) y el orden por nombre. |
| `src/main/clock.ts` | `localToday()`, la única función que dice «hoy» en el proceso principal. |
| `src/shared/contact.ts` | El tipo `Contact` (`id`, `name`, `stage`, `created_on`) y la reexportación de `ContactStage`, para que pantalla y proceso principal usen el mismo. |
| `src/shared/result.ts` | `Result`, `RuleError`, `ok` y `fail`, movidos desde `src/shared/rules/result.ts` porque ya no son solo de las reglas. |
| `src/shared/rules/index.ts` y otros cinco archivos de `rules/` | Solo cambia la ruta del import o reexport de `Result` (`'../result'`). Quien importaba `Result` desde `rules` no nota nada. |
| `tests/contacts-repository.test.ts` | Pruebas de las consultas, el orden, la persistencia al reabrir y `localToday`. |
| `tests/contacts-handlers.test.ts` | Pruebas de cada criterio de aceptación llamando a los manejadores sin Electron. |

## 4. Conceptos nuevos

**`ipcMain.handle` e `ipcRenderer.invoke`.** Son los dos extremos de una llamada entre procesos. La pantalla (proceso del renderer) no puede llamar funciones del proceso principal directamente; manda un mensaje con un nombre de canal y recibe una promesa. En el otro lado, `ipcMain.handle(canal, función)` registra qué función responde a ese nombre. Lo que devuelve la función es lo que recibe la pantalla. El nombre del canal es un texto, por eso vive en un solo lugar (`IPC` en `ipc.ts`).

**`contextBridge` y preload.** El preload es un script que corre antes que la pantalla, con acceso a `ipcRenderer`. Con `contextBridge.exposeInMainWorld('api', api)` deja disponible en la pantalla un objeto `window.api` con solo los métodos de `AppApi`. La pantalla nunca recibe `ipcRenderer` completo, así que no puede inventar canales ni mandar mensajes que no estén en la lista. (El aislamiento que hace esto posible ya se explicó en T-02.)

**Por qué se valida en el proceso principal aunque la pantalla también valide.** La validación de la pantalla sirve para ayudar al coach (avisar antes de enviar), no para proteger los datos: el código de la pantalla puede tener errores, y cualquier cosa que pueda enviar mensajes por `window.api` (por ejemplo, la consola de DevTools) puede mandar lo que quiera. El proceso principal es el único que escribe en la base, así que es el único lugar donde una regla se puede garantizar. Por eso el canal recibe `unknown` y no confía en nada: la entrada puede ser `null`, un número, un objeto sin `name` o un objeto con campos de más.

**`Result<T>` en vez de excepciones.** `Result<T>` es `{ ok: true, value }` o `{ ok: false, errors }`. Los datos que cruzan el IPC se copian con un algoritmo llamado *structured clone*, que copia datos simples (objetos, listas, textos, números) pero no conserva todo lo que tiene una excepción. Si el manejador lanzara un `Error`, Electron lo convertiría en un error de la llamada cuyo texto incluye el mensaje original, y se perderían el código y la estructura. El mensaje original podría además traer una ruta del equipo o el nombre de un contacto. Con `Result` el error es un dato más: con código estable, mensaje en español elegido por nosotros y la misma forma en todos los canales. Las excepciones quedan para errores de programación, y ni siquiera esas llegan a la pantalla: el `catch` las convierte.

**Consulta parametrizada e inyección SQL.** La inyección SQL ocurre cuando un texto del usuario se pega dentro de la sentencia SQL y la base lo interpreta como parte de la orden. Aquí el SQL es fijo y los valores van aparte, en los `?`; la base los trata siempre como datos. Una prueba guarda el nombre `x'); DROP TABLE contacts; --` y comprueba que se guarda tal cual, como nombre.

**Fecha local frente a UTC.** `new Date().toISOString()` da la fecha en UTC. En Costa Rica (UTC−6), después de las 6 p. m. UTC ya es «mañana», y el contacto quedaría con la fecha del día siguiente. `localToday()` usa `getFullYear`, `getMonth` y `getDate`, que son los valores del reloj local, y arma `AAAA-MM-DD`. Recibe `now` como parámetro con valor por defecto `new Date()` para poder probarla con fechas fijas.

**Inyección de dependencias.** Los manejadores no buscan lo que necesitan: lo reciben. `createContactHandler(db, input, today)` recibe la base y la función de «hoy» (por defecto `localToday`). Así las pruebas pasan una base temporal y una fecha fija, o una función que lanza, sin abrir Electron. `ipcMain` queda solo en `index.ts`, que es una capa muy delgada.

**Orden con `Intl.Collator` y no con `NOCASE`.** `COLLATE NOCASE` de SQLite ignora mayúsculas solo en letras ASCII: no iguala «Álvaro» con «alvaro». `Intl.Collator('es', { sensitivity: 'base' })` viene con Node, no agrega dependencias y trata igual mayúsculas y tildes. Por eso `listContacts` trae las filas ordenadas por `id` y las ordena en JavaScript; si dos nombres comparan igual, desempata por `id`, de modo que el resultado es siempre el mismo.

**Campos extra ignorados.** El manejador lee solo `name`. Si la entrada trae `stage: 'cliente'`, `id: 99` o `created_on`, no se usan: la etapa `'lead'` está escrita en el SQL, el `id` lo asigna la base y la fecha sale de `today()`. Así la interfaz no puede forzar una etapa saltándose las reglas.

## 5. Por qué así y no de otra forma

- **`Result` y no excepciones:** el error esperado y el inesperado salen con la misma forma, la pantalla maneja un solo caso y nunca recibe texto técnico.
- **`Result` en `src/shared/result.ts`:** ya lo usan los canales y no solo las reglas. Se reexporta desde `rules/index.ts` para no romper lo de T-16.
- **Manejadores separados de `index.ts`:** se prueban sin Electron.
- **Código de error genérico en el `catch`:** se descarta el mensaje original a propósito, porque podría contener rutas o datos personales. Tampoco se escribe nada en la consola.
- **Lectura de `name` dentro del `try` (observación del verificador):** una entrada con un getter que lanza, como `{ get name() { throw new Error('boom Ana') } }`, hacía que `Reflect.get` lanzara fuera del `try` y la excepción se saliera del manejador. Ahora está dentro del `try`: devuelve `contact-save-failed`, el mensaje no contiene `boom` ni `Ana` y no se escribe nada en la consola. Hay una prueba para ese caso.
- **Orden en JavaScript:** es lo único que cumple «sin distinguir mayúsculas ni tildes» sin librería nueva. Como todos los contactos se cargan en memoria para ordenarlos, es adecuado para el volumen de un coach; si algún día hiciera falta paginar, habría que revisarlo.

## 6. Qué podría romperse

- **Otra tarea que toque `ipc.ts` a la vez** (T-11, T-13): conflicto al integrar. El plan pide integrar una primero.
- **Un `catch` que oculta un error de programación:** si el código tiene un fallo, el coach ve «No se pudo guardar», no el error real. Todavía no hay registro de errores en archivo (T-47). Mientras tanto, las pruebas son la defensa.
- **Mensaje engañoso:** el texto de guardar sugiere revisar el disco, pero el `catch` también recoge otros fallos (por ejemplo, el reloj). El código genérico no distingue la causa.
- **Cambios de `Intl`:** el orden depende de los datos de idioma de la versión de Node/Electron; una actualización podría cambiar el orden de casos raros.
- **Cargar todos los contactos para ordenarlos:** con muchísimos registros sería lento.
- **Que alguien use `new Date().toISOString()` para «hoy»:** volvería el error de la fecha UTC. `localToday()` debe seguir siendo la única fuente.
- **Falta una prueba manual:** la comprobación en DevTools con `npm run dev` (`window.api.createContact` y `window.api.listContacts`) está pendiente.

## 7. Preguntas de autoevaluación

1. ¿Por qué el canal `contacts:create` recibe la entrada como `unknown` y vuelve a validar el nombre, aunque la pantalla ya lo haya validado?
2. ¿Qué diferencia hay entre devolver `{ ok: false, ... }` y lanzar una excepción desde un manejador de `ipcMain.handle`? Da dos razones para preferir la primera aquí.
3. Una persona crea un contacto a las 8 p. m. en Costa Rica. ¿Qué fecha tendría `created_on` si el código usara `toISOString()`, y qué fecha tiene con `localToday()`?

### Respuestas

1. Porque la validación de la pantalla solo ayuda al usuario; no protege los datos. Cualquier código que pueda llamar a `window.api` (un error de la pantalla, la consola de DevTools) puede mandar `null`, números u objetos raros. El proceso principal es el único que escribe en la base, así que es donde la regla se garantiza.
2. Con `Result` el error es un dato con código y mensaje que nosotros elegimos, con la misma forma en todos los canales; una excepción cruza el IPC convertida en un error cuyo texto incluye el mensaje original (que podría traer una ruta o un nombre) y sin nuestro código. Otras razones válidas: la pantalla maneja un solo caso, y el error esperado (nombre vacío) no es una falla del programa.
3. Las 8 p. m. en Costa Rica (UTC−6) son las 2 a. m. UTC del día siguiente, así que con `toISOString()` quedaría la fecha de mañana. Con `localToday()` queda la fecha de hoy, la del reloj local.
