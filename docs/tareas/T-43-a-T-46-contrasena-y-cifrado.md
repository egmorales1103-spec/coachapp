# Ficha de tarea — T-43 a T-46: contraseña, código de recuperación y base cifrada

Estado: **aprobada el 2026-12-13, con las 31 decisiones recomendadas (incluido el borrado automático de la decisión 13) y las 6 preguntas respondidas con la recomendación** · CRM: CD-T-43, CD-T-44, CD-T-45 y CD-T-46 en `docs/plan_crm.json` (se actualizan al aprobar) · Entrega 3 · Revisión humana: **sí** en las cuatro (respaldo, restauración y datos)

Una sola ficha para las cuatro tareas que cierran la Entrega 3. Con ellas los datos quedan cifrados: la app pide una contraseña al abrir, el coach guarda un código de recuperación en papel y cada copia viaja con su archivo de clave. Cada tarea conserva su propio alcance, criterios, verificación y PR; tres de ellas se dividen en partes por tamaño (decisiones 19, 23 y 30).

| Tarea | Qué entrega | Tamaño | Verificador (plan) | Depende de | Estado de sus dependencias |
|---|---|---|---|---|---|
| T-43 | Archivo de clave protegido por la contraseña y por el código, con las reglas de la contraseña y del código | M | **sí** | T-02, D31 | integradas y aprobada |
| T-44a | Motor del arranque: estados, crear, desbloquear, recuperar y cifrar los datos existentes | M | **sí** | T-24, T-38, T-42, T-43, D31 | **T-43 no** |
| T-44b | Canales de seguridad y arranque bloqueado: antes de desbloquear no se lee ni se genera nada | M | **sí** | T-44a, T-46a, T-46b | **no** |
| T-45a | Puerta de entrada y pantalla para desbloquear (y la de «falta el archivo de clave») | M | **sí** (excepción por el acceso) | T-44b | **no** |
| T-45b | Pantallas para crear la contraseña y para recuperarla con el código, con el aviso de pérdida | M | **sí** (excepción por el acceso) | T-44b | **no** |
| T-46a | Copias con clave: diaria, previa a migrar y previa a restaurar, cada una con su archivo de clave | M | **sí** | T-40, T-43 | **T-43 no** |
| T-46b | Restaurar con clave: comprobar copias cifradas, pedir la contraseña de su día y recifrar | M | **sí** | T-44a, T-46a | **no** |
| T-46c | Pantalla de restaurar: copias cifradas, sin cifrar o sin archivo de clave, y la contraseña de la copia | S | no (pasa igual, ver abajo) | T-46b | **no** |

Como en las fichas anteriores, todas pasan por el verificador aunque el plan diga «no» (pedido de Gabriel del 3 dic 2026).

**Cambios de dependencias respecto del plan** (decisión 31): T-46a ya no espera a T-44, porque solo necesita el archivo de clave de T-43, y el arranque que **enciende el cifrado** (T-44b) se integra **después** de que copias y restauración sepan manejar la clave. Así nunca hay un `main` donde los datos estén cifrados y el respaldo falle.

Ninguna de las cuatro crea migraciones de esquema (decisión 18), agrega dependencias (se usa `node:crypto`, como dice el ADR 0002) ni depende de D17, D18 o D32. **Una decisión borra datos de forma automática** (la copia sin cifrar que queda al cifrar, decisión 13): el CLAUDE.md pide aprobación humana para borrar datos, así que aprobar esa decisión es aprobar ese borrado. Ningún implementador ni verificador borra archivos de Gabriel: solo carpetas temporales.

**Antes de que T-44b empiece** (decisión 31): Gabriel instala el instalador real de T-42 y comprueba que sus datos de prueba siguen ahí (pendiente del 12 dic), y guarda a mano una copia de `%APPDATA%\coachapp-dev` antes del primer `npm run dev` con T-44b, porque esa apertura cifra sus datos de desarrollo.

---

## T-43 — Archivo de clave

### Objetivo

Las piezas puras que guardan la clave de la base **protegida dos veces**: una con la contraseña y otra con el código de recuperación. Con cualquiera de los dos se obtiene la misma clave de 32 bytes (`DatabaseKey` de T-42); sin ninguno, nadie la obtiene. Incluye las reglas de la contraseña (D31), cómo se genera y se escribe el código, y la escritura segura del archivo. No hay canales, pantallas ni arranque: solo funciones del proceso principal con sus pruebas.

### Punto de entrada

- `src/main/db/database-key.ts` (T-42): `DatabaseKey`, `DATABASE_KEY_BYTES`, `parseDatabaseKey`. No se cambia.
- Carpeta nueva `src/main/security/`: `key-file.ts` (crear, leer, escribir y abrir el archivo de clave) y `recovery-code.ts` (generar el código con `node:crypto`).
- Archivo nuevo `src/shared/rules/password.ts`: reglas puras de la contraseña y normalización del código, sin `node:crypto`, para que la interfaz (T-45) muestre los mismos mensajes. El proceso principal valida igual.
- Patrón de escritura atómica: `saveBackupFolder` en `src/main/backup/settings.ts` (`.parcial` + `flush` + renombre).
- Pruebas: archivos nuevos `tests/key-file.test.ts` y `tests/password-rules.test.ts`.

### Alcance

Entra:
- **Formato del archivo** (decisiones 1 a 4): `datos.db.clave`, JSON versión 1, con un identificador al azar de la clave (`keyId`), los parámetros de la derivación y **dos sobres** (`password` y `recovery`), cada uno con su sal, su nonce, el texto cifrado y la etiqueta de AES-256-GCM. Ningún campo guarda la clave, la contraseña, el código ni una fecha.
- `createKeyMaterial({ password, recoveryCode }, params?)`: genera una clave nueva al azar (`randomBytes(32)`), un `keyId` nuevo y los dos sobres; devuelve `{ key, keyFile }`.
- `unlockWithPassword(keyFile, password)` y `unlockWithRecoveryCode(keyFile, code)`: devuelven la `DatabaseKey` o un error tipado.
- `rewrapKey(key, keyId, { password, recoveryCode }, params?)`: mismo `key` y `keyId`, **dos sobres nuevos** con sal y nonce nuevos (lo usa la recuperación, decisión 8).
- `readKeyFile(path)` y `writeKeyFile(path, keyFile)`: leer y validar (forma, versión, tamaños, parámetros dentro de límites) y escribir de forma atómica.
- `generateRecoveryCode()`: 20 caracteres del alfabeto de Crockford en 5 grupos de 4 (decisión 6).
- `src/shared/rules/password.ts`: `checkNewPassword(password, repeat)` (decisión 7) y `normalizeRecoveryCode(texto)`.
- Derivación con `scrypt` **asíncrono** de `node:crypto` (no congela el proceso principal) con los parámetros de producción como constante; las pruebas pasan parámetros chicos **por argumento**, nunca por variable de entorno (decisión 17).
- Errores tipados con mensaje en español y sin rutas: `key-file-missing`, `key-file-damaged`, `key-file-unsupported-version`, `wrong-password`, `wrong-recovery-code`, `key-file-write-failed`.

No entra:
- Abrir la base con la clave, el arranque y los estados (T-44).
- Canales y pantallas (T-44b y T-45).
- Copiar el archivo de clave junto a las copias (T-46a).
- Cambiar la contraseña sabiendo la actual o generar un código nuevo sin haberlo usado (decisión 9).
- Un límite de intentos: es del arranque (T-44a, decisión 10).

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Ni la clave, ni la contraseña, ni el código aparecen en mensajes, errores (tampoco en `cause`), logs ni nombres de archivo.
- Solo `node:crypto`; ninguna dependencia nueva.
- Los parámetros de producción son `N = 2^17`, `r = 8`, `p = 1` (decisión 3) y no hay forma de bajarlos sin pasar un argumento.

Caso normal
- Crear con contraseña y código, escribir, leer y abrir con la contraseña: devuelve exactamente la misma clave de 32 bytes; con el código, también.
- Dos archivos creados con la misma contraseña y el mismo código tienen claves, sales, nonces y `keyId` distintos.
- `rewrapKey` con contraseña y código nuevos: la clave y el `keyId` no cambian; la contraseña y el código **viejos ya no abren el archivo nuevo**; los nuevos sí.
- El código generado tiene 20 caracteres del alfabeto, en grupos de 4 separados por guiones; 1 000 códigos generados no se repiten y usan todos los caracteres del alfabeto.
- El código se acepta en minúsculas, con espacios o sin guiones, y con `O` en vez de `0` o `I`/`L` en vez de `1`.
- Una contraseña con tildes escrita en forma compuesta o descompuesta abre igual (normalización NFC).
- `writeKeyFile` reemplaza un archivo existente de una sola vez y no deja `.parcial`.

Dato inválido o faltante
- Contraseña de 9 caracteres, solo espacios, de más de 128 caracteres o distinta de su repetición: `checkNewPassword` dice cuál regla falla; los caracteres se cuentan como en T-27 (puntos de código, no `.length`), así que 10 emojis cuentan como 10.
- Contraseña o código equivocados: `wrong-password` o `wrong-recovery-code`, sin distinguir «casi igual» de «muy distinto».
- Código con un carácter fuera del alfabeto o con otro largo: `wrong-recovery-code` sin derivar nada (no gasta tiempo de scrypt).
- Archivo que no es JSON, con un campo faltante, de otro tipo o con tamaños incorrectos: `key-file-damaged`.
- Versión 2 o desconocida: `key-file-unsupported-version`.
- Parámetros fuera de límites en el archivo (por ejemplo `N = 2^30`, que pediría gigas de memoria): `key-file-damaged` sin intentar derivar.
- Un byte cambiado en el texto cifrado, la etiqueta, la sal o el nonce de un sobre: ese sobre falla como contraseña equivocada; el otro sigue funcionando.
- Sobres intercambiados (el de la contraseña en el lugar del código) o `keyId` cambiado: falla, porque cada sobre está atado a su tipo y a su `keyId` (decisión 4).
- Archivo que no existe: `key-file-missing`.

Servicio externo caído
- Carpeta de solo lectura, disco lleno o archivo destino tomado por otro programa al escribir: `key-file-write-failed`, el archivo anterior queda intacto (mismos bytes) y no queda `.parcial`.
- Un `.parcial` propio de un intento cortado: la siguiente escritura lo reemplaza.
- Archivo tomado por otro programa al leer: error propio («no se pudo leer el archivo de clave»), distinto de «dañado».
- La derivación falla por memoria (`maxmem`): error propio, sin la contraseña en el mensaje.
- Sin internet o sin WhatsApp: no aplica.

### Verificación

- `npm run verificar` con la salida real en el PR.
- Pruebas de cada criterio con carpetas temporales y parámetros de scrypt chicos por argumento; una sola prueba usa los parámetros de producción y mide el tiempo (se anota en el PR, decisión 3).
- Verificador independiente con solo la ficha: intenta abrir con una contraseña casi igual, con la del otro sobre, con un sobre copiado de otro archivo, con parámetros alterados; buscar la clave, la contraseña o el código en los bytes del archivo, en los errores y en `cause`; lograr que una escritura fallida deje el archivo a medias; y encontrar un camino por el que producción use los parámetros de prueba.
- Manual de Gabriel: abrir un archivo de clave generado por una prueba y explicar qué es cada campo y por qué ninguno sirve sin la contraseña o el código.

### Entrega

- Rama `feat/archivo-de-clave`, PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar.

---

## T-44 — Arranque con contraseña

### Objetivo

La app abre bloqueada: **antes de la contraseña no abre la base, no respalda, no genera cobros y no arranca el vigilante del día**. Según lo que encuentre en la carpeta de datos, pide crear la contraseña (instalación nueva o datos todavía sin cifrar), pedirla para desbloquear o recuperarla con el código. Si hay datos sin cifrar, los cifra sin perder nada, aunque se corte a la mitad. Va en dos PR (decisión 19): **T-44a**, el motor, y **T-44b**, los canales y el arranque en `index.ts`, que es lo que enciende el cifrado.

### Punto de entrada

- T-43: `src/main/security/key-file.ts`, `recovery-code.ts` y `src/shared/rules/password.ts`.
- `src/main/db/open.ts` (`openDatabase` con `key` y, desde T-46a, `keyFilePath`), `src/main/db/database-key.ts` (`WrongKeyOrCorruptError`) y `src/main/db/startup-error.ts`.
- `src/main/restore/restore.ts`: patrón del reemplazo atómico (`.restaurando`, borrar `-wal`/`-shm` si están vacíos y renombrar encima).
- `src/main/backup/verified-copy.ts` (`writeVerifiedCopy`, con clave desde T-46a) y `src/main/backup/rules.ts` (numeración «más alto + 1»).
- `src/main/index.ts`: hoy abre la base en `app.whenReady()` antes de crear la ventana, después corre `backUpThenGenerate`, registra los canales, arranca el vigilante y registra los de restaurar. T-44b cambia ese orden.
- `src/main/dev/fictitious-data.ts`: `shouldLoadFictitiousData` y `openFictitiousDatabase`.
- Archivos nuevos: en T-44a, `src/main/security/startup-state.ts`, `encrypt-existing.ts`, `session.ts` (crear, desbloquear y recuperar) y `attempts.ts`; `src/main/db/file-header.ts` (¿el archivo es SQLite sin cifrar?) y `src/main/db/encrypted-export.ts` (copiar una base a un archivo nuevo cifrado con otra clave, que también usa T-46b); `src/shared/security.ts` (tipos y códigos). En T-44b, `src/main/security/handlers.ts`.
- Pruebas: archivos nuevos `tests/security-*.test.ts` y `tests/encrypted-export.test.ts`; las que necesitan archivo, con `openOnDisk()` (regla de T-61).

### Alcance

Entra, **PR 1 (T-44a): el motor**, sin canales ni cambios en `index.ts`:
- **Estado del arranque** (decisión 11), calculado **sin abrir la base**, solo mirando si existen `datos.db.clave` y `datos.db` y si la cabecera de `datos.db` es la de SQLite sin cifrar (`SQLite format 3\0`):

  | Estado | Qué hay | Qué pide |
  |---|---|---|
  | `create` | ni datos ni archivo de clave | crear contraseña; después se crea la base cifrada |
  | `protect-existing` | datos sin cifrar, sin archivo de clave | crear contraseña y cifrar los datos |
  | `unlock` | archivo de clave y datos cifrados | la contraseña o el código |
  | `unlock` (con cifrado pendiente) | archivo de clave y datos **sin cifrar** (se cortó el cifrado, o alguien copió un archivo viejo) | la contraseña o el código; después se termina de cifrar |
  | `unlock` (sin datos) | archivo de clave sin `datos.db` (por ejemplo, el criterio 4) | la contraseña o el código; después se crea una base cifrada vacía |
  | `missing-key-file` | datos que no son SQLite sin cifrar y ningún archivo de clave | buscar un archivo de clave (decisión 16) |

- **Crear** (decisión 20): `startCreation()` genera el código y lo guarda pendiente en memoria; `completeCreation({ password, passwordRepeat, recoveryCodeConfirmation })` valida la contraseña (T-43), exige que el código reescrito sea el pendiente, crea la clave, **escribe primero `datos.db.clave`** y después crea la base cifrada o cifra la existente.
- **Cifrar los datos existentes** (decisiones 12 y 13), en este orden y deteniéndose en el primer fallo:
  1. abre `datos.db` sin clave con `openDatabase` (migra si hace falta, como siempre) y hace `wal_checkpoint(TRUNCATE)`;
  2. comprueba el espacio libre: 3 veces el tamaño de la base;
  3. guarda una **copia sin cifrar verificada** con `writeVerifiedCopy`: `datos.db.sin-cifrar-AAAA-MM-DD[-n].bak`;
  4. borra solo su propio `datos.db.cifrando` (y sus `-wal`/`-shm`) de un intento anterior y copia la base a `datos.db.cifrando` **cifrada con la clave nueva** (`encrypted-export.ts`, decisión 12);
  5. comprueba `datos.db.cifrando` abriéndolo con la clave: `integrity_check` = ok, la misma `user_version` y la misma cantidad de filas en **cada** tabla;
  6. cierra la base, borra `-wal` y `-shm` si están vacíos (si el `-wal` tiene datos, se detiene) y **renombra `datos.db.cifrando` encima de `datos.db`**: ese renombre es el único paso que cambia los datos;
  7. abre `datos.db` con la clave y sigue el arranque normal.
- **Borrar la copia sin cifrar** (decisión 13): en la **siguiente** apertura desbloqueada que abre bien la base cifrada, se borran todas las `datos.db.sin-cifrar-*.bak`; si el borrado falla, se reintenta en la próxima apertura y no frena nada.
- **Desbloquear**: `unlock({ password })` lee el archivo, obtiene la clave, abre con `openDatabase(ruta, MIGRATIONS, { isDevelopment, key, keyFilePath })` y, si había cifrado pendiente, lo termina con los pasos de arriba.
- **Recuperar** (decisión 8): `startRecovery({ recoveryCode })` abre el sobre del código y genera un código nuevo pendiente; `completeRecovery({ password, passwordRepeat, recoveryCodeConfirmation })` reescribe `datos.db.clave` con `rewrapKey` (contraseña y código nuevos, de una vez) y desbloquea. Hasta ese momento, el archivo viejo sigue valiendo: cerrar la app a la mitad no deja al coach sin acceso.
- **Intentos fallidos** (decisión 10): `attempts.ts` cuenta los fallos seguidos de contraseña y de código juntos; desde el quinto, espera 30 s, y se duplica hasta 5 minutos. En memoria; un acierto lo pone en cero.
- **La clave en memoria** (decisión 15): el resultado de desbloquear es `{ db, key, keyFilePath }`, que el arranque entrega a los contextos que la necesitan; nada la guarda en una variable global ni la manda a la interfaz. Las claves intermedias de los sobres se llenan con ceros al terminar.
- `encrypted-export.ts`: `exportToEncryptedFile(origen, claveOrigen | null, destino, claveDestino)`; lo usan este cifrado y T-46b.
- `file-header.ts`: `isPlainSqliteFile(ruta)`.

Entra, **PR 2 (T-44b): canales y arranque bloqueado**:
- **Orden nuevo en `index.ts`** (decisión 14): se crea la ventana **primero**; solo se registran los canales `security:*`; con el desbloqueo exitoso se abre la base, se corre `backUpThenGenerate`, se registran los demás canales (incluidos los de respaldo y restaurar, con la clave y la ruta del archivo de clave en sus contextos), se arranca el vigilante y recién entonces el canal responde «desbloqueado». Antes de eso, cualquier otro canal no existe y la llamada se rechaza.
- **Canales** (contrato completo; T-45 lo usa sin cambiarlo):

  | Canal | Entrada | Respuesta |
  |---|---|---|
  | `security:getState` | — | `{ status, waitSeconds }` con `status` = `create`, `protect-existing`, `unlock`, `missing-key-file`, `unlocked` o `fictitious` |
  | `security:startCreation` | — | `{ recoveryCode }` (otra llamada reemplaza el pendiente) |
  | `security:create` | `{ password, passwordRepeat, recoveryCodeConfirmation }` | `{ unlocked: true }` |
  | `security:unlock` | `{ password }` | `{ unlocked: true }` |
  | `security:startRecovery` | `{ recoveryCode }` | `{ newRecoveryCode }` |
  | `security:completeRecovery` | `{ password, passwordRepeat, recoveryCodeConfirmation }` | `{ unlocked: true }` |
  | `security:chooseKeyFile` | — | `{ chosen: true }`; abre el diálogo de Windows desde el proceso principal (decisión 16) |

- Errores, con mensaje en español, sin rutas: `password-too-short`, `password-too-long`, `password-blank`, `password-mismatch`, `recovery-code-mismatch`, `creation-not-started`, `recovery-not-started`, `wrong-password`, `wrong-recovery-code`, `too-many-attempts` (el mensaje dice cuántos segundos faltan), `key-file-damaged`, `key-file-not-chosen`, `key-file-write-failed`, `encryption-not-enough-space`, `encryption-failed`, `already-unlocked` y `wrong-state` (por ejemplo, `security:create` cuando ya hay archivo de clave).
- **Después de una contraseña correcta**, los fallos de apertura (migración que falla, archivo bloqueado, clave que no corresponde a los datos) se muestran como hoy: cuadro de Windows con `describeStartupError` y cierre. `describeStartupError` suma el caso «falta el archivo de clave».
- **Conjunto ficticio** (decisión 17): `security:getState` responde `fictitious`, la base ficticia se abre como hoy (sin cifrar) y no se pide contraseña.
- `will-quit` cierra la base solo si se abrió.

No entra:
- Las pantallas (T-45). Entre la integración de T-44b y la de T-45, `npm run dev` con datos de desarrollo no se puede usar desde la interfaz (decisión 31).
- Copias y restauración con clave (T-46a y T-46b, que se integran antes).
- Cambiar la contraseña sabiendo la actual (decisión 9).
- Recifrar la base con una clave nueva (decisión 8).
- Borrar las copias sin cifrar que ya existían antes (decisión 13).

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Las pruebas usan carpetas temporales y parámetros de scrypt chicos; ninguna toca `%APPDATA%`.
- Ni la clave, ni la contraseña, ni el código aparecen en logs, errores o respuestas, salvo el código nuevo en las respuestas de `startCreation` y `startRecovery`.
- La contraseña se valida en el proceso principal aunque la interfaz ya la haya validado.

Caso normal
- Instalación nueva: crear con contraseña y código; existen `datos.db` cifrado y `datos.db.clave`; al reabrir se desbloquea con la contraseña y, en otra apertura, con el código (y la recuperación obliga a contraseña y código nuevos).
- Datos sin cifrar con contactos, membresías, cobros y pagos: después de crear la contraseña, el archivo no abre sin clave, no contiene en claro un nombre inventado, y **todas las tablas tienen las mismas filas** que antes; existe la copia `sin-cifrar` verificada; en la siguiente apertura desbloqueada, la copia se borra.
- Base sin cifrar con migraciones pendientes: se migra (con su copia previa) y después se cifra; los datos son los mismos.
- Antes de desbloquear: no existen `datos.db-wal` ni `-shm` nuevos, no se escribió ninguna copia de respaldo, no se generó ningún cobro y la fecha de modificación de `datos.db` no cambió.
- Con el desbloqueo: corre el respaldo, se generan los cobros que faltaban (incluidos los meses sin abrir) y llega el informe de generación, igual que hoy.
- Recuperar: después de `completeRecovery`, la contraseña vieja y el código viejo no abren; la contraseña nueva y el código nuevo sí; la base es la misma (mismos bytes antes y después de la recuperación, salvo lo que escriba el arranque).
- Archivo de clave sin `datos.db`: al desbloquear se crea una base cifrada vacía con la misma clave (camino del criterio 4).
- Conjunto ficticio: abre sin contraseña, como hoy.

Dato inválido o faltante
- Contraseña corta, larga, en blanco o distinta de la repetición: el error de cada regla, sin tocar archivos.
- Código reescrito distinto del mostrado: `recovery-code-mismatch` y no se escribe nada.
- `security:create` sin `startCreation`, o `completeRecovery` sin `startRecovery`: `creation-not-started` o `recovery-not-started`.
- Entradas que no son texto, objetos con campos de más o de otro tipo: el error de dato inválido, sin derivar nada.
- Contraseña o código equivocados: `wrong-password` o `wrong-recovery-code`; al quinto fallo seguido, `too-many-attempts` con la espera, y mientras dura, ni la contraseña correcta se prueba.
- Canal de datos (por ejemplo `contacts:list`) antes de desbloquear: se rechaza y no abre nada.
- `security:create` con un archivo de clave existente: `wrong-state`; `security:unlock` ya desbloqueada: `already-unlocked`.
- Archivo de clave dañado: `key-file-damaged`; el archivo y los datos quedan intactos.
- Archivo de clave de otra instalación (abre con su contraseña, pero la clave no corresponde): cuadro de «la clave no corresponde a estos datos o el archivo está dañado» y cierre; nada se modifica.
- Datos cifrados sin archivo de clave: estado `missing-key-file`.

Servicio externo caído
- Disco lleno al cifrar: `encryption-not-enough-space` antes de tocar nada, o `encryption-failed` si se llena a mitad; `datos.db` sigue sin cifrar y entero, sin `.cifrando` a medias, y el archivo de clave ya escrito deja el estado en «desbloquear con cifrado pendiente».
- Carpeta de solo lectura al crear: `key-file-write-failed`; no se crea nada.
- `datos.db` tomado por otro programa al desbloquear: el mensaje de siempre y cierre, sin cambiar nada.
- **Se repite:** el proceso se mata después de escribir el archivo de clave, después de la copia sin cifrar, a mitad de `datos.db.cifrando` y justo antes del renombre; en cada caso, la siguiente apertura pide la contraseña, termina el cifrado y las tablas tienen las mismas filas que al principio, sin duplicados ni faltantes. Las copias `sin-cifrar` repetidas se borran todas en la apertura siguiente.
- Falla al borrar la copia sin cifrar: la app abre igual y se reintenta en la próxima apertura.
- Sin internet o sin WhatsApp: no aplica.

### Verificación

- `npm run verificar` con la salida real en cada PR.
- Pruebas automáticas de cada criterio del PR 1 con el motor y fallas inyectadas (espacio, renombre que falla, proceso cortado simulado en cada paso); del PR 2, con los manejadores y un arranque simulado.
- Verificador independiente con solo la ficha, después de cada PR: intenta leer o generar algo antes de desbloquear (llamar canales de datos, provocar el vigilante del día con un cambio de fecha, pedir un respaldo); perder datos al cifrar cortando en cada paso; dejar un `.cifrando` que se use como datos; encontrar la clave, la contraseña o el código en logs, errores, respuestas o archivos; esquivar la espera de intentos (llamadas en paralelo, alternar contraseña y código); y que la recuperación deje vivo un sobre viejo.
- Manual con Playwright y `appData` temporal (llamando a `window.api` desde la prueba, porque las pantallas llegan con T-45): crear, cerrar, desbloquear, recuperar y el cifrado de una carpeta con datos sin cifrar copiada del conjunto ficticio.
- Gabriel, antes de T-44b: instala el instalador de T-42 y guarda una copia de `%APPDATA%\coachapp-dev`. Después de T-45: cifra sus datos de desarrollo con `npm run dev` y comprueba que todo sigue ahí.

### Entrega

- Ramas `feat/arranque-motor` (PR 1) y `feat/arranque-bloqueado` (PR 2, desde `main` actualizado con T-46a y T-46b integradas), cada PR de menos de 400 líneas sin contar pruebas. Si el PR 1 pasa de 400, se detiene y se avisa: el corte natural es sacar el cifrado de datos existentes a un PR propio.
- Apunte al cerrar el PR 2.

---

## T-45 — Pantallas de contraseña y código

### Objetivo

Lo que el coach ve antes de entrar: crear la contraseña y anotar el código, desbloquear, recuperar con el código y qué hacer si falta el archivo de clave. Todas dicen con claridad que **si pierde la contraseña y el código, pierde sus datos, y nadie puede recuperarlos, tampoco Master Solution** (ADR 0002). Usa solo los canales de T-44b. Va en dos PR (decisión 23): **T-45a**, la puerta de entrada y desbloquear, y **T-45b**, crear y recuperar.

### Punto de entrada

- `src/renderer/src/main.tsx`: monta una puerta nueva en vez de `App` directamente (decisión 22).
- Carpeta nueva `src/renderer/src/security/`: `SecurityGate.tsx` (T-45a), `UnlockScreen.tsx` y `MissingKeyFileScreen.tsx` (T-45a), `CreatePasswordScreen.tsx` y `RecoveryScreen.tsx` (T-45b), componentes compartidos `PasswordFields.tsx`, `RecoveryCodeDisplay.tsx` y `RecoveryCodeInput.tsx`, sus CSS y `security-view.ts` (textos y funciones puras).
- Reglas de T-43 en `src/shared/rules/password.ts` (mismos mensajes que el proceso principal).
- Componentes existentes: `Button`, `TextField`, `Notice`, `Icon`. Íconos nuevos `lock`, `key-round`, `eye` y `eye-off` en `lucide-icons.tsx` (solo T-45a).
- Patrón de estados de carga y error: `src/renderer/src/backup/BackupScreen.tsx`.
- Pruebas: archivo nuevo `tests/security-view.test.ts`.

### Alcance

Entra, **T-45a**:
- **Puerta** (`SecurityGate`): pregunta `security:getState` y muestra la pantalla que corresponde; con `unlocked` o `fictitious` monta `App` tal como hoy. Mientras pregunta, «Cargando…» sin datos.
- **Desbloquear**: campo de contraseña con «Mostrar» y «Abrir»; mientras el proceso principal comprueba (scrypt tarda cerca de medio segundo), «Comprobando…» y el botón no acepta otro clic. Errores en un `Notice`: contraseña incorrecta; espera con la cuenta regresiva de segundos y el botón desactivado; archivo de clave dañado. Enlace **«Olvidé mi contraseña»**, que lleva a la recuperación (T-45b; hasta entonces, el enlace no se muestra).
- **Falta el archivo de clave**: explica que los datos están cifrados y que hace falta un archivo `.clave` (el de una copia de respaldo sirve, con la contraseña del día de esa copia); botón «Buscar archivo de clave…» (`security:chooseKeyFile`) y después la pantalla de desbloquear.

Entra, **T-45b**:
- **Crear la contraseña** (decisión 20), en pasos:
  1. Aviso: «Tus datos se van a proteger con una contraseña y un código de recuperación. **Si perdés los dos, perdés tus datos: nadie puede recuperarlos, tampoco Master Solution.**» En `protect-existing`, además: «Los datos que ya cargaste se van a cifrar. Las copias de respaldo anteriores quedan sin cifrar hasta que las nuevas las reemplacen.»
  2. Contraseña y repetición, con la regla a la vista («Al menos 10 caracteres») y los errores de `checkNewPassword`.
  3. El código (`security:startCreation`) en letra grande, en 5 grupos: «Anotalo en papel y guardalo lejos de la computadora.» Casilla «Ya lo anoté en papel»; sin botón de copiar ni de imprimir (decisión 20).
  4. Reescribir el código completo para confirmar; si no coincide, se dice cuál grupo está mal sin mostrar el correcto.
  5. «Proteger mis datos» (`security:create`); mientras corre, «Protegiendo tus datos…» (en `protect-existing` puede tardar unos segundos).
- **Recuperar**: código de recuperación → contraseña nueva y repetición → código **nuevo** con los mismos pasos 3 y 4 → «Guardar y abrir». Aviso: «Tu código anterior deja de servir. Anotá el nuevo y tirá el papel viejo.»
- Volver atrás en cualquier paso sin perder lo ya escrito en ese paso; cerrar la app a la mitad no cambia nada (lo garantiza T-44).
- La contraseña y el código se borran del estado de React al terminar o al salir de la pantalla.
- Textos en `security-view.ts`, con pruebas.

No entra:
- Cambiar canales, reglas o mensajes de T-44b (si falta algo, se detiene y se avisa).
- «Cambiar contraseña» dentro de la app (decisión 9).
- Imprimir, copiar o guardar el código en un archivo.
- Medidor de fortaleza de la contraseña.

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Usa solo los canales `security:*` de T-44b; no toca `src/main/`, `src/preload/` ni `src/shared/` (salvo importar las reglas de T-43).
- La interfaz no guarda la contraseña ni el código en `localStorage`, en la URL ni en logs de consola.
- Las demás secciones siguen funcionando igual una vez desbloqueada.

Caso normal
- Instalación nueva: crear, anotar, reescribir y entrar a «Inicio».
- Abrir con la contraseña: entra a «Inicio» y los avisos de respaldo y generación aparecen como hoy.
- Recuperar con el código: pide contraseña y código nuevos, los confirma y entra; al reabrir, la contraseña nueva funciona.
- `protect-existing`: el aviso extra aparece y, al terminar, los datos de antes están.
- Conjunto ficticio: entra directo, sin ninguna pantalla de contraseña.

Dato inválido o faltante
- Contraseña de 9 caracteres o repetición distinta: el mensaje de la regla, sin llamar al canal.
- Código reescrito con un grupo mal: dice cuál grupo, sin mostrar el correcto; el botón final sigue desactivado.
- Sin marcar «Ya lo anoté en papel»: no se puede seguir.
- Contraseña incorrecta: mensaje, el campo queda vacío y con el foco; al quinto fallo, la cuenta regresiva.
- Archivo de clave dañado o faltante: la pantalla correspondiente; «Buscar archivo de clave…» cancelado no muestra error.

Servicio externo caído
- El canal rechaza o no responde: mensaje propio, la pantalla no queda en «Comprobando…» ni «Protegiendo…» para siempre (límite como en T-41) y se puede reintentar.
- Error de escritura del archivo de clave o disco lleno al cifrar: el mensaje del canal y «Reintentar».
- Doble clic o Enter repetido en «Abrir» o «Proteger mis datos»: un solo pedido.
- Sin internet o sin WhatsApp: no aplica.

### Verificación

- `npm run verificar` con la salida real en cada PR.
- Pruebas de `security-view.ts` (qué pantalla para cada estado, textos, comparación del código por grupos, cuenta regresiva).
- Verificador con solo la ficha (excepción por el acceso): entrar a la app sin contraseña (recargar la ventana, llamar canales, cambiar el estado de React desde las herramientas de desarrollo), ver la contraseña o el código después de usarlos (estado, DOM, consola), doble clic, foco y teclado en cada paso, textos que prometen algo que no pasa y el aviso de pérdida ausente en algún camino.
- Manual con Playwright y `appData` temporal: capturas de cada pantalla y estado.
- **Gabriel**, con la app real: crear, cerrar, abrir; cinco contraseñas mal y ver la espera; recuperar con el código; comprobar que la contraseña vieja ya no abre; abrir con el código nuevo.

### Entrega

- Ramas `feat/pantalla-desbloquear` (T-45a) y `feat/pantalla-crear-y-recuperar` (T-45b), cada PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar T-45b.

---

## T-46 — Copias y restauración con la base cifrada

### Objetivo

Que respaldar, copiar antes de migrar o de restaurar, y restaurar funcionen con la base cifrada, y que **cada copia viaje con su archivo de clave**: sin él, la copia no se abre fuera de esta instalación (ADR 0002). Una copia vieja se abre con la contraseña o el código de su día (D31). Va en tres PR (decisión 30): **T-46a**, las copias; **T-46b**, restaurar (motor y canal); **T-46c**, la pantalla de restaurar.

### Punto de entrada

- `src/main/backup/verified-copy.ts` (`writeVerifiedCopy`), `src/main/backup/daily.ts`, `src/main/backup/folder.ts` (`removeSurplusCopies`), `src/main/backup/handlers.ts` (`BackupContext`) y `src/main/backup/rules.ts` (`parseCopyName` ya ignora los `.clave` porque sus patrones terminan en `.db` o `.bak`).
- `src/main/db/premigration-copy.ts` y `src/main/db/open.ts` (la copia previa a migrar).
- `src/main/restore/inspect.ts` (hoy lee la copia a memoria y la abre sin clave), `restore.ts`, `handlers.ts`; `src/shared/restore.ts`; canales en `src/shared/ipc.ts`, `src/main/index.ts` y `src/preload/index.ts`.
- T-43 (`key-file.ts`) y T-44a (`encrypted-export.ts`, `file-header.ts`, `attempts.ts`).
- `src/renderer/src/backup/RestorePanel.tsx` y `restore-view.ts` (T-41).
- Pruebas: `tests/verified-copy*.test.ts`, `tests/backup-*.test.ts`, `tests/restore-*.test.ts` y `tests/restore-view.test.ts`.

### Alcance

Entra, **T-46a: copias con clave** (sin cambios en `index.ts`; sin clave todo sigue como hoy):
- `writeVerifiedCopy(db, destino, { key, keyFilePath })`: con clave, la copia (`VACUUM INTO`, que hereda el cifrado) se comprueba **abriéndola con la clave**; después se copia el archivo de clave actual a `<destino>.clave` (vía `.parcial` y renombre, comprobando que los bytes son iguales) y **recién al final** se renombra la copia: si el renombre de la copia existe, su archivo de clave también (decisión 24). Un `<destino>.clave` huérfano de un intento anterior se reemplaza.
- `runDailyBackup`, `createPremigrationCopy` y `openDatabase` reciben `key` y `keyFilePath` y los pasan.
- `removeSurplusCopies` borra cada copia **con su `.clave`**, y nunca toca `datos.db.clave`.
- Nombres emparejados: `coachapp-respaldo-AAAA-MM-DD.db.clave`, `datos.db.desde-vN-AAAA-MM-DD[-n].bak.clave` y `datos.db.antes-de-restaurar-AAAA-MM-DD[-n].bak.clave`.

Entra, **T-46b: restaurar con clave**:
- **Comprobar una copia cifrada** (decisión 27): la imagen en memoria de T-40 no pasa por el cifrado; la candidata se copia a una carpeta temporal propia dentro de la carpeta de datos (`comprobando/`), se abre ahí en solo lectura con la clave y la carpeta se borra al terminar (y al arrancar, si quedó). Las copias sin cifrar siguen el camino de T-40. El tope de 200 MB se mantiene.
- **Cada candidata dice su protección** (decisiones 25, 26 y 28): `unencrypted` (sin cifrar), `this-installation` (abre con la clave en memoria: se muestran sus cantidades sin pedir nada), `needs-secret` (trae su `.clave` pero es de otra clave) o `missing-key-file` (cifrada, sin `.clave` y no abre con la clave actual: no se puede restaurar). `RestoreCandidateView` suma el campo `protection`.
- **`restore:unlockCopy`** `{ id, secret }`: lee el `.clave` de esa copia, prueba `secret` como contraseña y como código, comprueba la copia con esa clave y devuelve la candidata con sus cantidades. La clave de la copia queda en memoria junto al token y se olvida con él. Los fallos cuentan para la espera de intentos (decisión 10).
- **`restoreFromCopy`** con clave: la copia previa a restaurar se escribe con `writeVerifiedCopy` y su `.clave`; el archivo preparado (`datos.db.restaurando`) se copia tal cual si la copia es de esta instalación, o **se recifra con la clave actual** (`exportToEncryptedFile`) si es de otra clave o está sin cifrar; se comprueba con la clave actual antes del reemplazo. `datos.db.clave` **no cambia**: después del reinicio se abre con la contraseña de hoy.
- Errores nuevos: `restore-copy-needs-secret` (restaurar una `needs-secret` sin desbloquearla), `restore-wrong-secret`, `restore-copy-missing-key-file` y `restore-too-many-attempts`.
- `restore:chooseFile`: el `.clave` de una copia externa es el que está a su lado con el mismo nombre más `.clave`.

Entra, **T-46c: la pantalla**:
- En la tabla de copias, una etiqueta por protección: «Sin cifrar», «Necesita la contraseña de ese día» y «Le falta su archivo de clave» (desactivada, con su motivo). Las de esta instalación no llevan etiqueta.
- Para una `needs-secret`: campo «Contraseña o código de recuperación del {fecha}» y «Abrir copia»; con éxito, aparecen sus cantidades y se puede confirmar.
- La confirmación agrega «Tu contraseña de hoy no cambia.» cuando la copia es de otra clave, y «Esta copia no está cifrada; al restaurarla queda cifrada con tu contraseña.» cuando es sin cifrar.

No entra:
- Borrar las copias sin cifrar que ya existían (se van con la poda normal, decisión 25).
- Adoptar el archivo de clave de la copia restaurada (decisión 26).
- Restaurar antes de crear la contraseña en una computadora nueva (decisión 29).
- Cambiar las reglas de D30, los nombres de las copias o el comportamiento sin clave.

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Sin clave (conjunto ficticio y pruebas anteriores), el comportamiento y las pruebas existentes no cambian.
- Ni rutas, ni nombres, ni la clave, la contraseña o el código aparecen en logs, errores o respuestas.
- La interfaz sigue sin ver ni mandar rutas: solo tokens.

Caso normal
- Respaldo diario con clave: en la carpeta quedan `coachapp-respaldo-{hoy}.db` y su `.clave`; la copia no abre sin clave ni contiene en claro un nombre inventado; con su `.clave` y la contraseña de hoy, abre en otra carpeta.
- Migración con base cifrada y migraciones pendientes: la copia previa se crea cifrada, con su `.clave`, y la migración termina (hoy falla de forma segura).
- La poda de diarias, previas a migrar y previas a restaurar borra cada copia con su `.clave`; `datos.db.clave` sigue ahí.
- Restaurar una copia de esta instalación: no pide contraseña, muestra cantidades, y tras el reinicio los datos son los de la copia y se abre con la contraseña de hoy.
- **Una copia vieja con la contraseña de su día:** se cambia la contraseña con el código (T-44), se restaura una copia de antes del cambio: si es de esta instalación, no pide nada; en otra instalación (computadora nueva, T-51), se abre con la contraseña vieja y, en otra prueba, con el código viejo, y después del reinicio se entra con la contraseña de esa computadora.
- **Criterio 4 con la base cifrada:** con datos cargados y una copia, se borra `datos.db`, se abre con la contraseña (base vacía), se restaura y vuelven todos los contactos, membresías, cobros y pagos.
- Restaurar una copia sin cifrar: queda cifrada con la clave actual y con los mismos datos.

Dato inválido o faltante
- Copia cifrada sin `.clave` que no abre con la clave actual: `missing-key-file`, desactivada; `restore:run` da `restore-copy-missing-key-file`.
- `.clave` dañado o de otra copia: `restore-wrong-secret` o `restore-copy-invalid`, sin tocar nada.
- Contraseña o código equivocados en `restore:unlockCopy`: `restore-wrong-secret`; al quinto fallo, `restore-too-many-attempts`.
- `restore:run` con una `needs-secret` sin desbloquear: `restore-copy-needs-secret`.
- `secret` vacío, de otro tipo o muy largo: error de dato inválido, sin derivar nada.
- Copia cifrada de una versión más nueva: `restore-copy-newer-version`, como hoy.

Servicio externo caído
- USB sacada después de escribir la copia y antes de su `.clave`: no queda la copia renombrada; queda a lo sumo un `.parcial` o un `.clave` huérfano, que el siguiente intento reemplaza; el resultado es `backup-failed`.
- Disco lleno o carpeta de solo lectura al copiar el `.clave`: `backup-failed`, sin copia a medias y con las anteriores intactas.
- Carpeta `comprobando/` que no se puede crear o un archivo tomado ahí: la candidata sale como «no se puede leer», sin tocar la copia original.
- Falla al recifrar el archivo preparado: `restore-failed`, sin cerrar la base y con los datos intactos.
- **Se repite:** respaldar dos veces el mismo día no duplica ni la copia ni su `.clave`; un proceso cortado a mitad de la restauración deja su `.restaurando` y el siguiente intento lo borra.
- Sin internet o sin WhatsApp: no aplica.

### Verificación

- `npm run verificar` con la salida real en cada PR.
- Pruebas de cada criterio con carpetas temporales, claves de prueba y fallas inyectadas (renombre que falla, disco lleno simulado, proceso cortado entre la copia y su `.clave`).
- Verificador independiente con solo la ficha, después de cada PR: intenta que quede una copia sin su `.clave` (o un `.clave` de otra copia al lado), que la poda borre `datos.db.clave`, que una copia cifrada quede legible, que restaurar cambie la contraseña de hoy, abrir una copia `needs-secret` sin su contraseña, esquivar la espera de intentos con `restore:unlockCopy`, que la carpeta `comprobando/` quede con datos o que la interfaz logre una ruta.
- Manual con Playwright y `appData` temporal: criterio 4 con la base cifrada y una copia de «otra instalación» (otra carpeta de datos) abierta con contraseña y con código.
- **Gabriel**, con una USB real: ver la copia y su `.clave` en la USB; copiar ambos a otra carpeta, restaurar con «Buscar otra copia…»; y repetir el criterio 4 con la base cifrada.

### Entrega

- Ramas `feat/copias-con-clave` (T-46a), `feat/restaurar-con-clave` (T-46b) y `feat/pantalla-restaurar-con-clave` (T-46c), cada PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar T-46b (y una sección corta para T-46c en el mismo apunte).

---

## Decisiones de diseño (aprobadas el 2026-12-13 con la primera opción de cada una)

**T-43: el archivo de clave**

1. **Nombre y lugar.** Recomendado: **`datos.db.clave`, al lado de `datos.db`**, y cada copia con `<nombre de la copia>.clave` al lado: el par se reconoce a simple vista y se mueve junto. Alternativa: guardarlo en otra carpeta o dentro de `respaldo.json`; se separa de los datos y es fácil olvidarlo al copiar. (Dentro de la base no se puede: la clave es la que abre la base.)
2. **Formato.** Recomendado: **JSON versión 1** con `format`, `version`, `keyId` (16 bytes al azar, no derivados de la clave), `kdf` (`scrypt` y sus parámetros) y dos sobres (`password` y `recovery`), con los bytes en base64. Gabriel puede abrirlo y entender cada campo, y una versión 2 se reconoce. Alternativa: un formato binario propio; más chico, pero ilegible al revisar y más fácil de leer mal.
3. **Cómo se convierte la contraseña en una clave.** Recomendado: **scrypt de `node:crypto` con `N = 2^17`, `r = 8`, `p = 1`**, 32 bytes y `maxmem` de 256 MB, asíncrono. Usa 128 MB de memoria por intento, lo que encarece mucho probar contraseñas con placas de video; tarda alrededor de medio segundo. Los parámetros se guardan en el archivo y al leer se aceptan solo dentro de límites (de `2^10` a `2^20`). Si en la máquina de Gabriel tarda más de 1,5 s, se baja a `2^16` antes de integrar. Alternativa: PBKDF2-SHA256 con 600 000 vueltas; no usa memoria, así que una placa de video lo ataca mucho más barato.
4. **Cómo se cifra cada sobre.** Recomendado: **AES-256-GCM**, con sal de 16 bytes y nonce de 12 bytes al azar **por sobre**, y como dato asociado `coachdesk-clave|1|<keyId>|<tipo de sobre>`: la etiqueta detecta cualquier cambio y un sobre no se puede mover al lugar del otro ni a otro archivo. Además, una contraseña equivocada se distingue de un archivo dañado, cosa que SQLite no puede (T-42). Alternativa: AES-CBC más HMAC; dos piezas que hay que combinar bien en vez de una.
5. **Escritura y fallas.** Recomendado: **`.parcial` con `flush` y renombre**, como `respaldo.json`: o queda el archivo viejo o el nuevo. Faltante, dañado y versión desconocida son errores distintos de «contraseña incorrecta». Alternativa: escribir directo; un corte deja un archivo a medias y con él, los datos inaccesibles.
6. **El código de recuperación.** Recomendado: **20 caracteres del alfabeto de Crockford** (dígitos y letras sin `I`, `L`, `O` ni `U`), en 5 grupos de 4 (`K7QD-9MXR-…`), generados en el proceso principal con `crypto.randomInt`. Son 100 bits: imposible de adivinar aunque el atacante tenga el archivo. Al escribirlo se aceptan minúsculas, espacios, sin guiones y las letras que se confunden (`O` por `0`, `I` y `L` por `1`). Alternativas: 12 dígitos (40 bits, se puede adivinar con el archivo en mano en días); 24 palabras (más fácil de dictar, pero hay que sumar una lista de 2 048 palabras en español al proyecto).
7. **Reglas de la contraseña (D31).** Recomendado: **mínimo 10 caracteres** contados como puntos de código después de normalizar a NFC, **máximo 128**, que no sea solo espacios y que la repetición coincida; **sin** exigir mayúsculas, números ni símbolos, y sin recortar espacios. La longitud es lo que más protege, y las reglas de composición llevan a contraseñas que se olvidan (y aquí olvidar ambas cosas es perder los datos). Alternativa: exactamente 10 caracteres; es una lectura literal de D31, pero limita sin motivo. Se pide a Gabriel que confirme la lectura (pregunta 1).
8. **Después de usar el código.** Recomendado: **la clave de la base no cambia; el archivo de clave se reescribe de una vez con dos sobres nuevos** (contraseña nueva y código nuevo). El archivo actual no conserva ningún sobre viejo; las copias viejas conservan el suyo, que es lo que pide D31. Así no se reescribe la base (menos riesgo) y el archivo de clave de cualquier copia sirve para rescatar los datos actuales con la contraseña de ese día (decisión 16). Lo que no protege: quien tenga el papel viejo **y** el `.clave` de una copia vieja **y** el `datos.db` actual puede leer los datos actuales; por eso la pantalla pide tirar el papel viejo. Alternativa: recifrar la base con una clave nueva en cada recuperación; cierra ese caso, pero reescribe toda la base, y cada copia vieja de esta instalación pasaría a pedir la contraseña de su día para restaurarse.

**T-44: el arranque**

9. **Cambiar la contraseña sin el código.** Recomendado: **fuera del MVP**: D31 solo pide el cambio tras usar el código, y el coach que quiera cambiarla puede usar «Olvidé mi contraseña» con su código. Alternativa: «Cambiar contraseña» en la pantalla Respaldo; es una tarea S más con su canal y su verificador (pregunta 2).
10. **Intentos fallidos.** Recomendado: **espera creciente en memoria desde el quinto fallo seguido** (30 s, duplicando hasta 5 minutos), compartida entre contraseña y código, y también para las copias de T-46b; sin bloqueo definitivo y sin borrar nada. Hay que ser honestos con lo que protege: solo frena a alguien sentado frente a la app; quien se lleva el archivo de clave puede probar contraseñas fuera de la app, y ahí lo único que lo frena es scrypt y el largo de la contraseña. Alternativas: nada (scrypt ya cuesta medio segundo por intento); un contador guardado en disco (el atacante lo borra, y suma un archivo que se puede dañar); borrar los datos tras N fallos (convierte un descuido en una pérdida).
11. **Cómo se sabe en qué estado arranca.** Recomendado: **sin abrir la base**: si existe `datos.db.clave`, si existe `datos.db` y si su cabecera dice «SQLite sin cifrar». Así antes de la contraseña no se escribe nada. Alternativa: intentar abrir la base; puede crear `-wal`/`-shm` o archivos nuevos y confunde «cifrada» con «dañada».
12. **Cómo se cifran los datos existentes.** Recomendado: **copiar la base a un archivo nuevo cifrado (`datos.db.cifrando`), comprobarlo tabla por tabla y reemplazar con un solo renombre**, con el archivo de clave escrito antes; si se corta, la siguiente apertura lo retoma. El mecanismo SQL lo confirma el implementador con una prueba al empezar T-44a, en este orden: `VACUUM INTO` con la clave del destino en la URI, o `ATTACH` con clave más `sqlcipher_export`; si ninguno funciona, se detiene y avisa. Alternativa: `PRAGMA rekey` sobre el mismo archivo; el ADR advierte que tiene límites en modo WAL y, si se corta, deja el único archivo de datos a medias.
13. **La copia sin cifrar que queda al cifrar.** Recomendado: **se guarda verificada (`datos.db.sin-cifrar-AAAA-MM-DD[-n].bak`) y se borra sola en la siguiente apertura desbloqueada que abre bien la base cifrada**: sirve de vuelta atrás si el cifrado falla, y no queda para siempre un archivo legible junto a los datos. **Borrar datos requiere aprobación humana (CLAUDE.md): aprobar esta decisión es aprobar ese borrado automático.** Las copias diarias, previas a migrar y previas a restaurar que ya existían sin cifrar no se tocan: se listan como «Sin cifrar» y la poda normal las reemplaza. Ningún coach real las tendrá (el cifrado llega antes que los datos reales, ADR 0002). Alternativas: borrarla enseguida, en la misma apertura (no prueba que la base cifrada abra tras un reinicio); dejarla y avisar al coach (queda una copia legible si no lo hace).
14. **Qué existe antes de desbloquear.** Recomendado: **la ventana y solo los canales `security:*`**; los demás se registran recién al desbloquear, así que una llamada antes de tiempo no tiene a quién llegar. No se abre la base, no se respalda, no se generan cobros, no arranca el vigilante del día. Después de una contraseña correcta, un fallo al abrir se muestra como hoy (cuadro de Windows y cierre). Alternativa: registrar todos los canales al inicio con una guarda «¿está desbloqueada?» en cada uno; más de 30 lugares donde olvidarse.
15. **La clave mientras la app está abierta.** Recomendado: **solo en el proceso principal**, dentro del resultado del desbloqueo (`{ db, key, keyFilePath }`), que se pasa a los contextos de respaldo y restauración como hoy se pasa `db`; nunca cruza a la interfaz ni a un log. La contraseña sí viaja de la interfaz al proceso principal (es la única forma de escribirla) y ahí se valida; el código viaja al revés una sola vez, para mostrarse. Las claves intermedias se llenan con ceros al terminar (JavaScript no permite hacerlo con los textos, se acepta). Alternativa: una variable global con la clave; cualquier módulo podría leerla o mandarla sin querer.
16. **Datos cifrados sin archivo de clave.** Recomendado: **una pantalla que lo explica y «Buscar archivo de clave…»** con el diálogo del proceso principal; sirve el `.clave` de cualquier copia de esta instalación (decisión 8), con la contraseña o el código del día de esa copia. Si abre la base, se copia como `datos.db.clave`. Alternativas: buscar solo el `.clave` más nuevo en la carpeta de respaldo (cómodo, pero falla si la USB no está); solo un mensaje y que el coach copie el archivo a mano en `%APPDATA%`.
17. **Conjunto ficticio, modo desarrollo y pruebas.** Recomendado: **el conjunto ficticio no se cifra ni pide contraseña** (se recrea en cada arranque y el ADR dice «desarrollo sin cifrado»); **`npm run dev` se comporta como producción** (pide contraseña y cifra `coachapp-dev`), para que el camino real se use todos los días; los parámetros chicos de scrypt **solo se pasan por argumento** desde las pruebas. Alternativa: saltar la contraseña en desarrollo con una variable de entorno; el camino real solo se probaría en el instalador, y una variable olvidada podría saltarla también ahí.
18. **Migración de esquema.** Recomendado: **ninguna**: el cifrado es del archivo, no de las tablas, y el archivo de clave vive aparte. Alternativa: guardar el `keyId` en la base para comprobar el par; **requiere una migración y su aprobación**, y abrir con la clave ya prueba que el par corresponde.
19. **T-44 en dos PR.** Recomendado: **T-44a, el motor sin canales, y T-44b, los canales y el orden nuevo de `index.ts`**: el verificador ataca el cifrado de datos existentes sin el arranque de por medio, como en T-40. Estimado de una sola tarea: unas 600 líneas sin pruebas.

**T-45: las pantallas**

20. **Cómo se asegura que el código quedó anotado.** Recomendado: **casilla «Ya lo anoté en papel» y reescribirlo completo**, sin botón de copiar ni de imprimir: un carácter mal anotado deja el código inservible, y eso se descubre recién el día que hace falta. Copiarlo al portapapeles lo deja al alcance de cualquier programa. Alternativa: reescribir solo 2 grupos al azar; menos tedioso, pero un error en los otros pasa sin aviso.
21. **Desbloquear y recuperar.** Recomendado: **una pantalla de contraseña con «Mostrar» y el enlace «Olvidé mi contraseña»**, que lleva al código y a los mismos pasos de creación. Alternativa: un solo campo que acepte contraseña o código; ahorra un clic, pero la recuperación tiene que forzar contraseña y código nuevos y es mejor que se vea como un camino aparte.
22. **Dónde viven.** Recomendado: **una puerta (`SecurityGate`) en `main.tsx`, a pantalla completa y sin barra lateral**, que monta `App` recién al desbloquear: así ninguna sección llama a un canal antes de tiempo. Alternativa: un modal sobre `App`; `App` ya habría pedido datos al montarse.
23. **T-45 en dos PR.** Recomendado: **T-45a (puerta, desbloquear, falta el archivo de clave) y T-45b (crear y recuperar)**, en paralelo; T-45b se integra segunda y solo suma sus pantallas a la puerta. Estimado de una sola tarea: unas 700 líneas con CSS. Alternativa: un solo PR grande, como T-41 (680 líneas, aceptado).

**T-46: copias y restauración**

24. **El archivo de clave de cada copia.** Recomendado: **una copia exacta del `datos.db.clave` de ese momento, al lado de la copia, escrita antes de renombrar la copia**: el renombre de la copia es la confirmación de que el par está completo. La poda borra el par. Alternativa: un solo `.clave` por carpeta de respaldo; si se pierde o se daña, se pierden todas las copias, y no respeta «la contraseña de su día».
25. **Copias viejas sin cifrar.** Recomendado: **no se tocan; se listan como «Sin cifrar» y se pueden restaurar** (quedan cifradas al entrar). Alternativa: borrarlas al cifrar; borra datos de una USB que el coach puede no tener conectada (pregunta 4).
26. **Restaurar una copia cifrada.** Recomendado: **primero se prueba la clave en memoria** (todas las copias de esta instalación abren con ella: no se pide nada y se ven sus cantidades); si no abre, se pide **la contraseña o el código del día de esa copia** y el archivo preparado **se recifra con la clave actual**, así que la contraseña de hoy no cambia y `datos.db.clave` queda igual. Alternativa: adoptar el `.clave` de la copia restaurada; después del reinicio habría que usar la contraseña vieja, y en una computadora nueva se descartaría la contraseña recién creada (pregunta 3, sobre la lectura de D31).
27. **Cómo se comprueba una copia cifrada.** Recomendado: **en una copia temporal dentro de la carpeta de datos (`comprobando/`), abierta con la clave en solo lectura**, que se borra al terminar: la imagen en memoria de T-40 casi seguro no pasa por el cifrado (el implementador lo confirma con una prueba de pocas líneas antes de elegir), y abrir la copia en su lugar deja `-wal`/`-shm` a su lado (hallazgo del verificador de T-40). Alternativa: abrir en su lugar; vuelve el hallazgo de T-40.
28. **Una copia cifrada sin su archivo de clave.** Recomendado: **si abre con la clave actual, se restaura igual; si no, sale desactivada con «Le falta su archivo de clave»**. Alternativa: pedir que el coach busque el `.clave` con un diálogo; otro canal para un caso raro.
29. **En una computadora nueva (T-51).** Recomendado: **primero se crea la contraseña, como en cualquier instalación, y después se restaura desde «Respaldo» con «Buscar otra copia…»** y la contraseña o el código de esa copia. Un solo camino de arranque. Alternativa: ofrecer «Restaurar una copia» en la primera pantalla; obliga a restaurar sin base abierta, lo que cambia el motor de T-40.
30. **T-46 en tres PR.** Recomendado: **T-46a (copias), T-46b (restaurar: motor y canal) y T-46c (pantalla)**, como T-40 y T-41: el verificador ataca las copias sin la restauración de por medio. Estimado de una sola tarea: unas 700 líneas.

**Plan**

31. **Orden, paralelismo y cuándo se enciende el cifrado.** Recomendado: **el cifrado se enciende al final** (T-44b), cuando copias y restauración ya saben manejar la clave, y T-45 entra justo después. Cinco tandas (ver el plan de abajo). Mientras T-45 no esté integrada, `npm run dev` con datos de desarrollo no se usa desde la interfaz: Gabriel usa `npm run dev:ficticio` y no se genera ningún instalador en esa ventana. Antes de T-44b, Gabriel instala el instalador de T-42 y guarda una copia de `coachapp-dev`. Alternativa: el orden del plan (T-44 entera, después T-45 y T-46); habría un `main` con datos cifrados donde el respaldo falla todos los días y la copia previa a migrar frena cualquier actualización.

---

## Plan de implementación en paralelo

Lo usa el planificador para delegar en el `implementador` y el `verificador`. Dos pistas por tanda, un implementador por pista. Ninguna tarea tiene migración de esquema.

### Paso 0, antes de lanzar nada

1. Gabriel aprueba esta ficha y sus decisiones (o las cambia), incluido el borrado automático de la decisión 13, y responde las preguntas de abajo.
2. El planificador integra esta ficha sola, en un PR de docs (`docs/ficha-t43-a-t46`), con los cambios de dependencias en `docs/plan.md` y `docs/plan_crm.json`, para que las pistas partan de un `main` que la tiene.
3. Se crean los worktrees de cada tanda desde `origin/main` actualizado (C mayúscula), con `npm ci` y `node node_modules/electron/install.js`.

### Las pistas

| Tanda | Pista | Carpeta | Orden | Verificador |
|---|---|---|---|---|
| 1 | A | `C:\dev\coachapp` | T-43 | después de la tarea |
| 1 | B | — | libre (T-47 solo si su ficha se aprueba; o un pendiente de la Entrega 2 con ficha, como T-62 o T-63) | — |
| 2 | A | `C:\dev\coachapp` | T-44a | después de la tarea |
| 2 | B | `C:\dev\coachapp-t46` | T-46a | después de la tarea |
| 3 | A | `C:\dev\coachapp` | T-46b | después de la tarea |
| 3 | B | — | libre | — |
| 4 | A | `C:\dev\coachapp` | T-44b (**enciende el cifrado**) | después de la tarea |
| 4 | B | `C:\dev\coachapp-t46c` | T-46c | después de la tarea |
| 5 | A | `C:\dev\coachapp` | T-45a | después de la tarea |
| 5 | B | `C:\dev\coachapp-t45b` | T-45b | después de la tarea |

- **T-44a y T-46a empiezan cuando T-43 está integrada.**
- **T-46b empieza cuando T-44a y T-46a están integradas** (usa `encrypted-export.ts`, `attempts.ts` y las copias con clave).
- **T-44b empieza cuando T-46b está integrada**, y después de los dos pendientes manuales de Gabriel (instalador de T-42 y copia de `coachapp-dev`).
- **T-46c empieza cuando T-46b está integrada**; no depende de T-44b.
- **T-45a y T-45b empiezan apenas T-44b está integrada.** T-45b se integra después de T-45a.
- Al cerrar cada tanda se borran sus worktrees.

### Qué archivos toca cada tarea

| Tarea | Archivos que puede tocar | No toca |
|---|---|---|
| T-43 | `src/main/security/key-file.ts`, `recovery-code.ts`, `src/shared/rules/password.ts`, `tests/key-file.test.ts`, `tests/password-rules.test.ts` | `src/main/db/`, `index.ts`, canales, interfaz |
| T-44a | `src/main/security/` (archivos nuevos: `startup-state.ts`, `encrypt-existing.ts`, `session.ts`, `attempts.ts`), `src/main/db/file-header.ts`, `src/main/db/encrypted-export.ts`, `src/shared/security.ts`, sus pruebas | `open.ts`, `premigration-copy.ts`, `src/main/backup/`, `index.ts`, canales, interfaz |
| T-46a | `src/main/backup/verified-copy.ts`, `daily.ts`, `folder.ts`, `handlers.ts` (solo `BackupContext`), `src/main/db/open.ts`, `src/main/db/premigration-copy.ts`, sus pruebas | `src/main/security/`, `src/main/restore/`, `index.ts`, interfaz |
| T-46b | `src/main/restore/`, `src/shared/restore.ts`, `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts` (solo el canal nuevo y los campos opcionales del contexto de restaurar), sus pruebas | `src/main/security/` (salvo importar), `src/main/backup/`, interfaz |
| T-44b | `src/main/security/handlers.ts`, `src/main/index.ts`, `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/db/startup-error.ts`, sus pruebas | `src/main/backup/`, `src/main/restore/`, interfaz |
| T-46c | `src/renderer/src/backup/RestorePanel.tsx` (y su CSS), `restore-view.ts`, `tests/restore-view.test.ts` | `src/main/`, `src/shared/`, `src/renderer/src/security/`, íconos |
| T-45a | `src/renderer/src/main.tsx`, `src/renderer/src/security/` (puerta, desbloquear, falta el archivo de clave, componentes compartidos, `security-view.ts`), `lucide-icons.tsx`, `tests/security-view.test.ts` | `src/main/`, `src/shared/`, `src/renderer/src/backup/` |
| T-45b | `src/renderer/src/security/` (crear y recuperar; en `SecurityGate.tsx` solo sumar sus estados), `tests/security-view.test.ts` (solo agregar casos) | `main.tsx`, íconos, `src/main/`, `src/shared/` |

En la tanda 2, T-44a y T-46a no comparten archivos. En la tanda 4, T-44b es solo proceso principal y T-46c solo interfaz. En la tanda 5, T-45a y T-45b comparten `SecurityGate.tsx` y la prueba de vista: T-45a los crea y T-45b solo agrega después de integrar T-45a. Si un implementador necesita tocar un archivo fuera de su fila, se detiene y avisa al planificador.

### Puntos de integración

1. **Tanda 2:** T-44a y T-46a pueden integrarse en cualquier orden.
2. **Antes de T-46b:** T-44a y T-46a integradas y `C:\dev\coachapp` actualizado.
3. **Antes de T-44b:** T-46b integrada, instalador de T-42 instalado por Gabriel y copia de `coachapp-dev` guardada.
4. **Tanda 4:** T-44b y T-46c pueden integrarse en cualquier orden.
5. **Tanda 5:** T-45a primero, después T-45b actualizada desde `main`. Entre T-44b y T-45b no se genera instalador.
6. Antes de cada merge: CI en verde, verificador sin hallazgos abiertos y Gabriel explica el cambio.

### Pruebas manuales en paralelo

- Las carpetas comparten `%APPDATA%\coachapp-dev`: las pruebas manuales de los implementadores y verificadores van con el lanzador de Playwright y `appData` temporal (con `app.setPath`, lección de T-40), nunca con `npm run dev` ni `npm run dev:ficticio`.
- Nadie cifra, restaura ni borra sobre los datos de Gabriel; solo carpetas temporales. El primer cifrado de `coachapp-dev` lo hace Gabriel, después de T-45 y con su copia guardada.
- Las contraseñas y códigos de las pruebas son inventados y no se reutilizan en ningún otro lado.
- Las pruebas de Vitest se corren desde PowerShell en la carpeta de cada pista, con C mayúscula.

### Al cerrar

- Apuntes en `docs/apuntes/`: T-43; T-44 al cerrar T-44b; T-45 al cerrar T-45b; T-46 al cerrar T-46b (con T-46c).
- Marcar T-43 a T-46 como integradas en `docs/plan.md` y `docs/plan_crm.json`, en un PR de docs, con las decisiones que tocan otras tareas: **T-49** instala el candidato y crea la contraseña (estado `create`); **T-50** ensaya la vuelta atrás con una copia previa a migrar cifrada y su `.clave`; **T-51** crea la contraseña en la otra computadora y restaura con la contraseña y, en otra prueba, con el código del día de la copia (decisiones 26 y 29); **T-52** carga los datos de ejemplo restaurando una copia ficticia (sin cifrar o cifrada con una contraseña de prueba); **T-53** explica la contraseña, el código en papel, el archivo `.clave` de cada copia y qué hacer si falta.
- Actualizar el ADR 0002 con «Resultado de T-43 a T-46» (formato del archivo, parámetros medidos, mecanismo de cifrado de datos existentes que funcionó) y el CLAUDE.md (stack con `better-sqlite3-multiple-ciphers`, mapa con `src/main/backup/`, `src/main/restore/` y `src/main/security/`, y la regla «nada abre la base antes de desbloquear»).
- Borrar los worktrees.

## Riesgos

- **Perder datos al cifrar los existentes:** copia sin cifrar verificada antes, comprobación tabla por tabla, un solo renombre y retomar si se corta; el verificador corta en cada paso. Señal: una prueba de «se repite» con otra cantidad de filas. Plan B: no integrar T-44b y volver a la copia.
- **El coach pierde la contraseña y el código:** aviso en cada pantalla, reescritura completa del código, guía de T-53 y aviso al comprar (ADR 0002). Es un riesgo aceptado: nadie puede recuperar los datos.
- **La clave, la contraseña o el código terminan en un log, un error o la interfaz:** errores con mensaje fijo, sin `cause` con datos, y el verificador los busca en cada PR.
- **El mecanismo para cifrar una base existente no funciona como se espera** (`VACUUM INTO` con otra clave o `sqlcipher_export`): se prueba al empezar T-44a; plan B: `PRAGMA rekey` sobre `datos.db.cifrando` (una copia, no el original) con `journal_mode = DELETE`. Si nada funciona, se detiene y se revisa el ADR 0002.
- **La comprobación en memoria de T-40 no sirve con copias cifradas:** se confirma al empezar T-46b y se usa la carpeta `comprobando/` (decisión 27).
- **scrypt demasiado lento o sin memoria en una computadora vieja:** se mide en la máquina de Gabriel y en T-49 en una limpia; plan B, `N = 2^16` (los parámetros viajan en el archivo, así que los archivos viejos siguen abriendo).
- **Un `main` a medias entre integraciones** (cifrado sin pantallas): el cifrado se enciende al final y T-45 entra justo después; sin instalador en esa ventana.
- **Que una parte crezca:** T-44, T-45 y T-46 ya van divididas; si un PR pasa de 400 líneas sin pruebas, se detiene y se avisa.
- **Conflictos entre pistas:** tabla de archivos de arriba; lo que esté fuera de su fila se consulta antes.

## Preguntas para el PM (respondidas el 2026-12-13: se aplica la recomendación; sin ficha extra para la pista B por ahora)

1. **D31 dice «10 caracteres».** ¿Es un mínimo? La ficha recomienda mínimo 10 y máximo 128 (decisión 7). Si es así, conviene escribirlo en la ficha de arranque.
2. **¿«Cambiar contraseña» dentro de la app en el MVP?** La recomendación es que no (decisión 9); si se quiere, es una tarea S nueva en la Entrega 3 o en el Cierre.
3. **Lectura de D31 «un respaldo viejo se abre con la contraseña de su día».** La ficha lo interpreta como «fuera de esta instalación, una copia pide la contraseña o el código de su día», y dentro de la app abierta las copias de esta instalación se restauran sin pedirla, conservando la contraseña de hoy (decisiones 8 y 26). ¿Estás de acuerdo?
4. **Copias viejas sin cifrar** (en la USB y en la carpeta de datos): ¿se dejan para que la poda normal las reemplace (recomendado, decisiones 13 y 25) o querés una opción para borrarlas?
5. **Comentarios en archivos que estas tareas tocan.** `open.ts`, `premigration-copy.ts`, `startup-error.ts`, `index.ts`, `preload/index.ts`, `ipc.ts` y `app-config.ts` todavía tienen comentarios de antes de la regla del 30 nov. ¿Se quitan en los archivos que cada tarea toca, en un commit aparte? (Recomendado: sí, solo en esos archivos.)
6. **Pista B libre en las tandas 1 y 3.** ¿Querés ficha de T-47 (registro de errores) o de algún pendiente de la Entrega 2 (T-58, T-62, T-63, T-64) para aprovecharla?
