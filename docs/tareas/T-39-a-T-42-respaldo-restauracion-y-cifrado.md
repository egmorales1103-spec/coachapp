# Ficha de tarea — T-39 a T-42: pantalla del respaldo, restauración y librería cifrada

Estado: **aprobada el 2026-12-11, con las 24 decisiones recomendadas** · CRM: CD-T-39, CD-T-40, CD-T-41 y CD-T-42 en `docs/plan_crm.json` · Entrega 3 · Revisión humana: **sí** en T-40 y T-42 (respaldo, restauración y datos); no en T-39 y T-41

Una sola ficha para cuatro tareas, con un plan en dos tandas de dos pistas: primero **T-39 y T-40**, después **T-41 y T-42**. Cada tarea conserva su propio alcance, criterios, verificación y PR; ninguna se mezcla con otra en una rama.

| Tarea | Qué entrega | Tamaño | Verificador (plan) | Depende de | Estado de sus dependencias |
|---|---|---|---|---|---|
| T-39 | Pantalla «Respaldo»: carpeta, estado, «Respaldar ahora» y aviso visible | S | no | T-38 | integrada |
| T-40 | Restaurar: comprobar la copia, guardar los datos actuales, reemplazar, migrar y reabrir | M, en dos PR (decisión 13) | **sí** | T-05, T-38, D30 | integradas |
| T-41 | Pantalla para elegir una copia, confirmar y restaurar | S | no | T-40 | **T-40 no** |
| T-42 | Cambiar a la librería del ADR 0002 y comprobar que abre con clave y carga en la app empaquetada | M | **sí** | T-06 | integrada |

Como en las fichas anteriores, las cuatro pasan por el verificador aunque el plan diga «no» (pedido de Gabriel del 3 dic 2026).

**T-42 agrega una dependencia nueva** (`better-sqlite3-multiple-ciphers`, ya aceptada en el ADR 0002) y el CLAUDE.md pide aprobación humana antes de agregarla: aprobar esta ficha es aprobarla (decisión 17). Ninguna de las cuatro crea migraciones ni depende de D17, D18 o D32. Ninguna cifra datos reales: el cifrado de la base llega con T-43 a T-46.

---

## T-39 — Pantalla del respaldo

### Objetivo

El coach ve en una pantalla dónde se guardan sus copias, cuándo se hizo la última y cómo salió el último intento; puede elegir o cambiar la carpeta y pedir una copia en el momento. Si no hay carpeta, o si la carpeta no está o el respaldo falló, un **aviso visible** arriba de todas las secciones lo dice hasta que se resuelva. Usa solo los canales ya verificados de T-38.

### Punto de entrada

- `src/renderer/src/App.tsx`: sección nueva `backup`, última de la navegación, y el aviso global (decisión 2).
- Carpeta nueva `src/renderer/src/backup/`: `BackupScreen.tsx`, `BackupScreen.module.css`, `BackupNotice.tsx` (+ su CSS) y `backup-view.ts` (funciones puras).
- Canales de T-38: `window.api.getBackupStatus`, `chooseBackupFolder`, `runBackupNow`; tipos de `src/shared/backup.ts`. Evento `onGenerationReport` (T-25) para recargar al cambiar el día.
- Patrón a seguir: `src/renderer/src/charge-generation/GenerationNotice.tsx` y `generation-notice-view.ts`.
- Componentes: `Button`, `Notice`, `EmptyState`, `Icon`. Ícono nuevo `hard-drive` en `lucide-icons.tsx`.
- Pruebas: archivo nuevo `tests/backup-view.test.ts`.

### Alcance

Entra:
- **Sección «Respaldo»** con: carpeta elegida (la ruta completa, que es del propio coach y no va a logs), «Último respaldo: 11 dic 2026» (o «Hoy», o «Todavía no hay copias»), el resultado del último intento con su texto (decisión 4) y dos botones: **«Elegir carpeta»** (o «Cambiar carpeta» si ya hay una) y **«Respaldar ahora»**.
- Estados: cargando (sin datos viejos a la vista), error al leer el estado (aviso con «Reintentar»), sin carpeta (`EmptyState` con «Elegir carpeta»), con carpeta, y datos ficticios (decisión 5).
- **Aviso global** `BackupNotice`, por encima del contenido de cualquier sección y junto al de generación de cobros (decisión 2):
  - sin carpeta: recordatorio con «Elegir carpeta»; se puede cerrar hasta la próxima apertura;
  - carpeta ausente (`folder-missing`): aviso con el mensaje del canal y «Reintentar»; **no se puede cerrar** mientras siga así;
  - respaldo fallido (`backup-failed`): aviso de error con el mensaje del canal y «Reintentar»; no se puede cerrar;
  - copia hecha pero con la poda fallida (`pruneFailed`): aviso de advertencia que sí se puede cerrar;
  - nada que avisar: no se muestra.
- «Reintentar» y «Respaldar ahora» llaman a `runBackupNow`; elegir carpeta llama a `chooseBackupFolder` (el diálogo lo abre el proceso principal). Mientras corren, el botón está en «Guardando…» y no acepta otro clic.
- Recarga del estado: al abrir, al entrar a la sección y cuando llega un informe de generación (el cambio de día corre el respaldo justo antes).
- Textos y plurales en `backup-view.ts`, con pruebas.

No entra:
- Restaurar (T-40 y T-41) ni ninguna acción de borrado.
- Cambiar canales, reglas o mensajes de T-38 (si falta algo, se detiene y se avisa).
- Notificaciones del sistema de Windows.
- Avisar que «hace N días que no hay copia»: el respaldo corre al abrir y no hay otra fuente de verdad que el último intento.
- Cifrado y archivo de clave (T-42 a T-46).

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Usa solo `getBackupStatus`, `chooseBackupFolder`, `runBackupNow` y `onGenerationReport`; no toca `src/main/` ni `src/shared/`.
- Las demás secciones siguen funcionando igual.

Caso normal
- Con carpeta y copia de hoy: «Último respaldo: Hoy», intento «Ya hay una copia de hoy», sin aviso global.
- «Respaldar ahora» con copia nueva por hacer: queda «Copia guardada» y la fecha de hoy.
- Elegir carpeta con el diálogo reemplazado: se muestra la carpeta nueva, el respaldo de hoy y el aviso global desaparece.
- Cambio de día con la app abierta: al llegar el informe, el estado se recarga.

Dato inválido o faltante
- Sin carpeta: `EmptyState` y recordatorio global; «Cerrar» lo oculta hasta la próxima apertura y el de falla no tiene «Cerrar».
- Diálogo cancelado (`folder-not-chosen`): mensaje neutro «No se eligió ninguna carpeta. Se sigue usando la anterior.»; no cambia nada.
- Carpeta de datos, de red o sin permiso de escritura: el mensaje de cada código, sin la ruta.

Servicio externo caído
- USB desconectada: aviso con «Conectala y apretá Reintentar»; con la USB de vuelta, «Reintentar» lo resuelve y el aviso desaparece.
- Disco lleno o carpeta de solo lectura: aviso de error con el mensaje de `backup-failed`; las copias anteriores siguen.
- El canal rechaza la llamada: mensaje propio, la pantalla no queda cargando para siempre y no muestra datos a medias.

### Verificación

- `npm run verificar` con la salida real en el PR.
- Pruebas de `backup-view.ts` (cada resultado y su texto, plurales, fechas, qué aviso se muestra y si se puede cerrar).
- Verificador con solo la ficha: respuestas fuera de orden (informe de generación mientras se elige carpeta, doble clic), foco del teclado, avisos que no se pueden cerrar y textos que no coinciden con el canal.
- Manual con Playwright y `appData` temporal (diálogo reemplazado en el lanzador): capturas de los estados. **Gabriel prueba con una USB real** (la prueba que quedó pendiente en T-38): elegir la USB, abrir, sacarla, abrir de nuevo, ver el aviso, ponerla y apretar «Reintentar».

### Entrega

- Rama `feat/pantalla-respaldo`, PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar.

---

## T-40 — Restaurar

### Objetivo

Los canales y el motor que reemplazan los datos por los de una copia, sin perder nada si algo sale mal: comprueban que la copia sirve, **guardan antes una copia de los datos actuales**, reemplazan el archivo y reinician la app, que migra al abrir si la copia es de una versión anterior. Es el criterio de éxito 4: se borra el archivo de datos, se restaura una copia y todo vuelve a estar.

### Punto de entrada

- `src/main/backup/rules.ts` (T-37): `parseCopyName`, `preRestoreCopyName`, `copiesToRemove` con la clase `pre-restore`.
- `src/main/backup/verified-copy.ts` (T-38): `writeVerifiedCopy`; `src/main/backup/folder.ts`: `listFileNames`, `removeSurplusCopies`; `src/main/backup/settings.ts`: `readBackupFolder`, `realPathOf`, `isInsideDataFolder`.
- `src/main/db/open.ts` y `migrate.ts` (T-05): `openDatabase` ya migra y hace la copia previa; la restauración no la duplica.
- `src/main/index.ts`: arranque, `registerHandlers`, `startDayWatcher` y `will-quit`; ahí se cierra la base y se reinicia la app.
- Carpeta nueva `src/main/restore/`; tipos nuevos en `src/shared/restore.ts`; canales en `src/shared/ipc.ts`, `src/main/index.ts` y `src/preload/index.ts`.
- Pruebas: archivos nuevos `tests/restore-*.test.ts`.

### Alcance

Entra, **PR 1: el motor** (sin canales ni reinicio):
- **Candidatas** (decisiones 6 y 7): `listRestoreCandidates` junta las copias reconocidas por `parseCopyName` de la carpeta de respaldo (diarias) y de la carpeta de datos (previas a migrar y previas a restaurar). De cada una informa, **sin abrir la ruta a la interfaz**: `id`, tipo, fecha del nombre, versión de la base (`user_version`), cantidad de contactos y de cobros, y `problem` (`newer-version`, `unreadable` o `null`). Se abre cada copia solo para leer, sin crear archivos.
- `restoreFromCopy(db, opciones)`, en este orden y deteniéndose en el primer fallo:
  1. valida: la copia es un archivo normal, no es el archivo de datos en uso, abre solo para lectura, `integrity_check` = ok, `user_version` entre 1 y la versión de esta app, y tiene las tablas de contactos, membresías y cobros; si es más nueva que la app, `restore-copy-newer-version`;
  2. comprueba el espacio libre: tamaño de la base por 3 como mínimo (decisión 9); si no alcanza, `restore-not-enough-space`;
  3. **guarda los datos actuales** con `writeVerifiedCopy` en la carpeta de datos, con el nombre `datos.db.antes-de-restaurar-AAAA-MM-DD[-n].bak` y el número «más alto + 1» (función pura nueva en `rules.ts`); si falla, `restore-pre-copy-failed` y no se toca nada;
  4. prepara el archivo nuevo: borra solo su propio `datos.db.restaurando` de un intento anterior, copia la copia elegida a ese nombre y la vuelve a comprobar;
  5. cierra la base y **reemplaza** `datos.db` renombrando el preparado encima (en el mismo disco es atómico: o queda el viejo o el nuevo); borra `datos.db-wal` y `datos.db-shm` si quedaron, para que un registro viejo no se aplique a la base nueva;
  6. solo con todo lo anterior bien, quita las previas a restaurar que sobran (3, D30) sin quitar la recién hecha; si el borrado falla, la restauración vale.
- Devuelve `{ restoredFrom, preRestoreCopy }` o el error, y si la base quedó cerrada (`databaseClosed`), para que el PR 2 sepa si hay que reiniciar.
- Una sola restauración a la vez (`restore-in-progress`).
- Con el conjunto ficticio: `restore-disabled-fictitious` (decisión 12).

Entra, **PR 2: canales y reinicio**:
- **`restore:listCopies`** → `listRestoreCopies`: las candidatas del PR 1.
- **`restore:chooseFile`** → `chooseRestoreFile`: abre el diálogo de Windows **desde el proceso principal** para una copia fuera de las carpetas conocidas (decisión 8, el caso de una computadora nueva); devuelve una candidata `external` con un `id` opaco que el proceso principal guarda en memoria.
- **`restore:run`** `{ id }` → `restoreCopy`: el `id` solo puede ser uno que el proceso principal entregó antes; la interfaz **nunca manda una ruta ni un nombre de archivo**. Corre el motor, y si la base quedó cerrada (con éxito o no), detiene el vigilante del día y reinicia la app con `app.relaunch()` y `app.exit(0)` (decisión 10). Si falló después de cerrar la base, un cuadro de Windows lo explica antes de reiniciar con los datos de antes.
- Errores: `restore-id-invalid`, `restore-copy-not-found`, `restore-copy-invalid`, `restore-copy-newer-version`, `restore-copy-unreadable`, `restore-not-enough-space`, `restore-pre-copy-failed`, `restore-replace-failed`, `restore-in-progress`, `restore-disabled-fictitious`, `restore-file-not-chosen` y `restore-failed`. Mensajes en español, **sin rutas ni nombres de personas**.

No entra:
- La pantalla (T-41).
- Restaurar una base cifrada ni el archivo de clave (T-46).
- Restaurar una copia de una versión **más nueva** de la app.
- Cambiar `openDatabase` o las migraciones: la migración al reabrir es la de siempre.
- Una vuelta atrás parcial (solo algunas tablas): se restaura el archivo entero.

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Las pruebas usan carpetas temporales y fechas inyectadas; ninguna toca `%APPDATA%` ni carpetas reales.
- Ni rutas, ni nombres, ni teléfonos aparecen en logs o errores técnicos.

Caso normal
- Restaurar una copia diaria: al reabrir, todas las tablas son iguales a las de la copia; existe `antes-de-restaurar-{hoy}.bak` con los datos que había antes (abre sola y es igual a la base previa).
- **Criterio 4:** con datos cargados y una copia hecha, se borra `datos.db`, se abre la app (base nueva), se restaura la copia y vuelven todos los contactos, membresías, cobros y pagos.
- Copia de una versión anterior de la base: al reabrir se migra, se crea la copia previa a migrar y no se pierde ningún dato.
- Restaurar dos veces el mismo día: los nombres de las previas a restaurar siguen la numeración «más alto + 1»; con 3 anteriores quedan 3, la nueva incluida.
- No quedan `datos.db-wal`, `datos.db-shm` ni `datos.db.restaurando` después de restaurar.
- `restore:listCopies` muestra cada copia con su tipo, fecha, versión y cantidades; una copia con la base dañada sale con `problem`.

Dato inválido o faltante
- `id` faltante, de otro tipo o que el proceso principal nunca entregó: `restore-id-invalid`, sin leer nada.
- Copia que ya no está (se sacó la USB entre listar y restaurar): `restore-copy-not-found`, datos intactos.
- Archivo de 0 bytes, texto renombrado a `.db`, bytes alterados o sin las tablas esperadas: `restore-copy-invalid`, datos intactos y sin copia previa nueva.
- Copia con `user_version` mayor que la de la app: `restore-copy-newer-version`.
- Pedir restaurar el propio archivo de datos: `restore-copy-invalid`.
- Cancelar el diálogo de archivo: `restore-file-not-chosen`, nada cambia.
- Dos restauraciones seguidas: la segunda recibe `restore-in-progress`.

Servicio externo caído
- Disco lleno (espacio simulado): `restore-not-enough-space` antes de tocar nada; si se llena al copiar, `restore-pre-copy-failed` o `restore-failed`, sin dejar archivos a medias y con los datos intactos.
- Copia tomada por otro programa: `restore-copy-unreadable`, datos intactos.
- Falla al guardar la copia previa: no se reemplaza nada.
- Falla al reemplazar con la base ya cerrada (archivo tomado por otro programa): `restore-replace-failed`, el archivo de datos original sigue entero, se informa y la app reinicia con los datos de antes.
- Corte a mitad (proceso matado después de preparar el archivo nuevo): el siguiente intento borra su `datos.db.restaurando` y sigue; nunca se usa como datos.
- Falla al quitar una previa vieja: la restauración vale.
- Sin internet o sin WhatsApp: no aplica.

### Verificación

- `npm run verificar` con la salida real en cada PR.
- Pruebas automáticas de cada criterio con carpetas temporales y fallas inyectadas (espacio, copia bloqueada, renombre que falla).
- Verificador independiente con solo la ficha, después de cada PR: intenta que se pierdan los datos actuales (sin copia previa, con un fallo a mitad), que se reemplace con una copia dañada o de otra versión, que la interfaz logre elegir una ruta, que quede un WAL viejo aplicado a la base nueva, y que dos restauraciones se crucen.
- Manual con Playwright y `appData` temporal: el reinicio con `app.relaunch()` funciona en el build; criterio 4 de punta a punta con diálogos reemplazados. Gabriel repite el criterio 4 una vez con una USB real.

### Entrega

- Ramas `feat/restaurar-motor` (PR 1) y `feat/restaurar-canales` (PR 2, desde `main` actualizado), cada PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar el PR 2.

---

## T-41 — Pantalla para restaurar

### Objetivo

En la pantalla «Respaldo», el coach ve sus copias, elige una, entiende **qué va a pasar** y confirma. Usa solo los canales de T-40.

### Punto de entrada

- `src/renderer/src/backup/BackupScreen.tsx` (T-39): sección nueva «Restaurar una copia» y un panel de confirmación; archivos nuevos `RestorePanel.tsx` (+ CSS) y `restore-view.ts` (funciones puras).
- Canales de T-40: `window.api.listRestoreCopies`, `chooseRestoreFile`, `restoreCopy`.
- Componentes: `Button` (variante peligro), `Table`, `Notice`, `Tag`, `EmptyState`.
- Pruebas: archivo nuevo `tests/restore-view.test.ts`.

### Alcance

Entra:
- **Lista de copias** en una tabla: fecha (con «hace N días»), tipo («Diaria», «Antes de actualizar», «Antes de restaurar», «Otra copia»), versión, contactos y cobros. Una copia con `problem` aparece desactivada con su motivo («Es de una versión más nueva de la app», «No se puede leer»).
- **«Buscar otra copia…»**: abre `chooseRestoreFile` y agrega la elegida a la lista.
- **Confirmación** (decisión 14), con un resumen en palabras: «Vas a volver tus datos al {fecha}. Todo lo que anotaste después se va a perder. Antes se guarda una copia de tus datos de hoy. La app se va a reiniciar.» Si la copia es de una versión anterior: «Al abrir se van a actualizar y se guarda una copia antes». Un botón de peligro «Restaurar y reiniciar» y «Cancelar».
- Mientras se restaura: la pantalla queda bloqueada con «Restaurando…» y ningún botón acepta clics; al terminar, «Datos restaurados. La app se está reiniciando…».
- Errores: el mensaje del canal en un `Notice`, con la lista intacta para elegir otra.
- Sin copias: `EmptyState` que explica dónde buscar (carpeta de respaldo) y ofrece «Buscar otra copia…».
- Con el conjunto ficticio: la sección dice que no se puede restaurar.
- Texto y fechas en `restore-view.ts`, con pruebas.

No entra:
- Cambiar los canales de T-40 (si falta algo, se detiene y se avisa).
- Restaurar solo algunas tablas o ver el contenido de la copia.
- Borrar copias desde la pantalla.

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Usa solo los tres canales de T-40; no toca `src/main/` ni `src/shared/`. La interfaz nunca ve ni manda una ruta: solo `id`.

Caso normal
- Elegir una copia diaria, confirmar y ver «Restaurando…»; el resumen muestra la fecha y, en la prueba con la app real, los datos vuelven a ser los de la copia tras el reinicio.
- Una copia de versión anterior muestra el aviso de actualización.

Dato inválido o faltante
- Copia con `problem`: desactivada, con su motivo, y no se puede confirmar.
- Sin copias: estado vacío con «Buscar otra copia…».
- Cancelar el diálogo de archivo: no cambia la lista y no muestra un error.

Servicio externo caído
- La copia ya no está o no se puede leer: el mensaje del canal, la lista sigue ahí y no queda «Restaurando…» para siempre.
- El canal rechaza la llamada: mensaje propio y botones activos de nuevo.
- Doble clic en «Restaurar y reiniciar»: un solo pedido.

### Verificación

- `npm run verificar` con la salida real en el PR.
- Pruebas de `restore-view.ts` (tipos, días, textos de la confirmación, qué copias se pueden elegir).
- Verificador con solo la ficha: doble clic, cerrar el panel mientras restaura, respuestas fuera de orden, teclado y foco al abrir y cerrar la confirmación, textos que prometen algo que no pasa.
- Manual con Playwright: capturas de la lista, la confirmación, el bloqueo y un error; criterio 4 de punta a punta con la pantalla.

### Entrega

- Rama `feat/pantalla-restaurar`, PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar.

---

## T-42 — Cambiar a la librería cifrada

### Objetivo

La app usa `better-sqlite3-multiple-ciphers` 13.2.0, como decidió el ADR 0002, y `openDatabase` sabe abrir una base **con clave**. Nada cambia para el coach: los datos siguen sin cifrar hasta que T-44 pida la contraseña. Se comprueba que la librería carga en las pruebas, en Electron y **en la app empaquetada**, que una clave incorrecta se rechaza y que `VACUUM INTO` de una base cifrada da una copia cifrada.

### Punto de entrada

- `package.json`, `package-lock.json`, `.npmrc` (`ignore-scripts=true`) y `electron-builder.config.ts` (qué viaja y qué se desempaqueta).
- `src/main/db/open.ts`: el único lugar que abre la base (ADR 0002).
- Los cinco archivos de `src/main` que importan `better-sqlite3` (`db/open.ts`, `backup/verified-copy.ts`, `charge-generation/generate.ts`, `dev/fictitious-data.ts`, `plans/handlers.ts`) y 28 archivos de `tests/` (incluido el script del bloqueo en `tests/support/lock-holder.ts`).
- `src/main/db/startup-error.ts`: el mensaje de un archivo que no se puede abrir.
- ADR 0002 (spike S2) y `.github/workflows/ci.yml` (`npm audit --omit=dev`).
- Pruebas: archivo nuevo `tests/db-encryption.test.ts`; resultados manuales en `docs/pruebas/T-42-cifrado-empaquetado.md`.

### Alcance

Entra:
- **Dependencia** (decisiones 17 y 18): `better-sqlite3-multiple-ciphers` 13.2.0 exacta (MIT; depende de `node-addon-api`, como la actual) reemplaza a `better-sqlite3` y, si el paquete trae sus tipos (`index.d.ts`), se quita `@types/better-sqlite3`. Si los tipos no alcanzan para `Database.Database` y `SqliteError`, se detiene y se avisa.
- **Cambio mecánico de los imports** al nombre real (decisión 18), en un solo commit aparte para que se pueda revisar sin leer nada más.
- **`openDatabase`** recibe una clave opcional (decisión 21): un `DatabaseKey` de 32 bytes. Con clave, la configura **antes de cualquier lectura** con el esquema elegido en la decisión 19; sin clave se comporta exactamente como hoy.
- **Error de clave** (decisión 22): una base cifrada abierta sin clave, o con una clave incorrecta, lanza un error propio (`wrong-key-or-corrupt`) con mensaje en español y sin rutas; `describeStartupError` lo entiende. Ni la clave ni su valor van en mensajes, logs ni errores técnicos.
- **`electron-builder.config.ts`**: se ajustan los patrones de `files` y `asarUnpack` al paquete nuevo (el binario de Windows de 64 bits; sin `deps` ni `src`), se mantiene `npmRebuild: false`.
- **Prueba en la app empaquetada** (decisión 23): `npm run instalador`, ejecutar `dist\win-unpacked` y comprobar que la app abre la base; además, el mismo ejecutable corrido como Node (`ELECTRON_RUN_AS_NODE=1`) carga el módulo empaquetado, abre una base con clave, rechaza una incorrecta y hace `VACUUM INTO`. Se anota con la salida real en `docs/pruebas/T-42-cifrado-empaquetado.md`.
- Revisión del ADR 0002: se agrega «Resultado de T-42» con lo que se comprobó, el tamaño del instalador antes y después y la versión de SQLite que usa.

No entra:
- Cifrar el archivo de datos existente o activar el cifrado por defecto (T-44).
- La contraseña, el código de recuperación y el archivo de clave (T-43 a T-45).
- Hacer que respaldo y restauración abran copias cifradas: `writeVerifiedCopy`, la copia previa a migrar y T-40 siguen trabajando con bases sin cifrar hasta T-46 (se prueba que `VACUUM INTO` produce una copia cifrada, pero no se integra).
- Cambiar migraciones, reglas o pantallas.
- Actualizar Electron u otras dependencias.

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Sin clave, el comportamiento y las pruebas existentes no cambian: `npm test` pasa entero con la librería nueva y sin tocar lo que comprueba cada prueba.
- `npm ci` con `ignore-scripts=true` instala el binario listo, sin compilar nada; el CI de GitHub (Windows) pasa, incluido `npm audit --omit=dev`.
- La clave no aparece en logs, errores, mensajes ni nombres de archivo.

Caso normal
- Base nueva con clave: se crea, se migra hasta la última versión, se escribe y se vuelve a abrir con la misma clave y los datos están.
- Con la clave, el archivo en disco **no se abre** con SQLite sin cifrado y no contiene en claro los textos guardados (se busca un nombre inventado en los bytes).
- Una base sin clave se sigue abriendo como siempre y se puede abrir de nuevo después del cambio de librería (los datos de hoy no se tocan).
- `VACUUM INTO` de una base cifrada produce un archivo que solo abre con la misma clave.
- Modo WAL con base cifrada nueva: funciona y los cambios en el WAL se leen al reabrir.
- La app empaquetada abre la base; la ejecución como Node del ejecutable empaquetado abre una base con clave.

Dato inválido o faltante
- Clave incorrecta: `wrong-key-or-corrupt`, el archivo no se modifica (mismos bytes y fecha).
- Base cifrada abierta sin clave: el mismo error.
- Clave que no tiene 32 bytes, vacía o de otro tipo: se rechaza antes de tocar el archivo.
- Archivo que no es una base de datos: el mensaje de siempre (`describeStartupError`).
- Base de una versión más nueva que la app, con y sin clave: el mensaje de siempre y sin tocarla.

Servicio externo caído
- Archivo bloqueado por otro programa (con y sin clave): se rinde enseguida con el mensaje de siempre (`busy_timeout` de T-57).
- Disco lleno o carpeta de solo lectura al crear la base cifrada: el error de siempre y ningún archivo a medias.
- Que el binario nativo no cargue (`MODULE_NOT_FOUND` o binario equivocado): el mensaje de «no se pudo abrir el archivo de datos» sin rutas; se prueba simulando la falla.

### Verificación

- `npm run verificar` con la salida real en el PR y CI en verde.
- Pruebas automáticas de cada criterio en `tests/db-encryption.test.ts`, con carpetas temporales.
- `npm run instalador` y la prueba del ejecutable empaquetado, con la salida real, el tamaño del instalador y la versión de SQLite, en `docs/pruebas/T-42-cifrado-empaquetado.md`.
- Verificador independiente con solo la ficha: intenta abrir la base cifrada con SQLite sin cifrar, con una clave casi igual y sin clave; buscar la clave o datos en claro en el archivo, en los logs y en los errores; que la copia con `VACUUM INTO` quede legible; y que algo del empaquetado dependa de la carpeta de desarrollo.
- Manual de Gabriel: instalar el instalador real, abrir la app y comprobar que sus datos de prueba siguen ahí.

### Entrega

- Rama `feat/libreria-cifrada` en un worktree propio, con **dos commits separados**: el cambio mecánico de imports y el resto. PR de menos de 400 líneas sin contar pruebas ni el cambio mecánico de imports ni `package-lock.json`.
- Apunte al cerrar.

---

## Decisiones de diseño (pendientes de aprobación; se recomienda la primera opción)

**T-39**

1. **Dónde vive la pantalla.** Recomendado: **sección «Respaldo», última de la barra lateral**, con ícono `hard-drive`: el coach la busca por lo que hace. Alternativa: dentro de «Inicio»; mezcla el resumen del negocio con la configuración.
2. **Qué avisos son cerrables.** Recomendado: **el recordatorio de «sin carpeta» se puede cerrar hasta la próxima apertura; la carpeta ausente y el respaldo fallido no**, porque son el aviso visible que pide la ficha de arranque y significan que los datos hoy no están protegidos. Alternativa: todos cerrables; un fallo repetido pasaría desapercibido.
3. **Cómo se reintenta.** Recomendado: **«Reintentar» y «Respaldar ahora» llaman a `runBackupNow`**; no se vuelve a leer el estado en cada foco de ventana. Alternativa: refrescar al volver a la ventana; la lectura no vuelve a copiar, así que mostraría el mismo fallo.
4. **Textos de cada resultado.** Recomendado, fijos en `backup-view.ts` y revisables antes de aprobar: `created` «Copia guardada»; `already-today` «Ya hay una copia de hoy»; `no-folder` y `folder-missing`, `backup-failed`: el mensaje del canal; `created` con `pruneFailed` «Se guardó la copia, pero no se pudieron quitar copias viejas»; `disabled-fictitious` «Con datos ficticios no se respalda». Alternativa: texto propio de la pantalla para cada caso; duplicaría los mensajes que ya viajan en el resultado.
5. **Datos ficticios.** Recomendado: **la sección explica que con datos ficticios no se respalda**, desactiva los botones y no muestra aviso global (es un modo de desarrollo). Alternativa: ocultar la sección; se vería distinto en cada modo.

**T-40**

6. **Qué se puede restaurar.** Recomendado: **cualquier copia reconocida**: las diarias, las previas a migrar y las previas a restaurar. La previa a migrar es la vuelta atrás del manual («reinstalar la versión anterior y restaurar esa copia»), así que tiene que estar en la lista. Alternativa: solo las diarias; la vuelta atrás quedaría sin camino dentro de la app.
7. **De dónde salen las copias.** Recomendado: **las diarias de la carpeta de respaldo y las previas de la carpeta de datos, listadas por el proceso principal**; la interfaz solo recibe un `id`. Alternativa: que la interfaz pida el nombre del archivo; más superficie para validar.
8. **Una copia fuera de esas carpetas.** Recomendado: **`restore:chooseFile`, un diálogo abierto por el proceso principal**: en una computadora nueva no hay carpeta de respaldo guardada (`respaldo.json` vive en la carpeta de datos) y es el caso del criterio 4 y de T-51. Alternativa: solo copias de las carpetas conocidas; no se podría restaurar en otra computadora.
9. **Espacio en disco.** Recomendado: **comprobar antes de tocar nada que hay tres veces el tamaño de la base libre** (la copia previa, el archivo preparado y el reemplazo). Alternativa: no comprobar y confiar en que la copia falle; el mensaje llegaría después de una copia a medias.
10. **Cómo se «reabre».** Recomendado: **`app.relaunch()` y `app.exit(0)`**: los canales y el vigilante del día guardan la conexión vieja y volver a conectarlos todos es mucho cambio con riesgo. Alternativa: reabrir la base dentro del mismo proceso; obliga a rehacer cada canal. Al reiniciar, la apertura normal migra y respalda (T-05 y T-06). Con `npm run dev` el reinicio puede no funcionar; se prueba en el build.
11. **Si falla con la base ya cerrada.** Recomendado: **el archivo original queda entero (el reemplazo es un renombre), un cuadro de Windows explica el fallo y la app reinicia con los datos de antes**; no se guarda un archivo de resultado. Alternativa: guardar un `restauracion.json` que la app lea al abrir; más piezas para un caso muy raro.
12. **Con el conjunto ficticio.** Recomendado: **no se puede restaurar** (`restore-disabled-fictitious`): `datos-ficticios.db` se recrea en cada arranque y esa restauración se perdería. Alternativa: permitirlo; confunde la prueba.
13. **Dos PR.** Recomendado: **PR 1 el motor y PR 2 los canales y el reinicio**, en la misma pista y uno después del otro: el verificador ataca el reemplazo sin el diálogo ni el reinicio de por medio. El tamaño estimado de una sola tarea (unas 450 a 500 líneas sin pruebas) pasaría de 400.

**T-41**

14. **Cuánta confirmación.** Recomendado: **un panel que dice con palabras qué se pierde, qué se guarda antes y que la app se reinicia, con un botón de peligro y «Cancelar»**, sin pedir escribir una palabra: la copia previa hace que no se pierda nada de hoy. Alternativa: escribir «RESTAURAR»; más fricción para un coach que ya tiene la red de seguridad.
15. **Qué se muestra de cada copia.** Recomendado: **fecha, tipo, versión y cantidades de contactos y cobros**: con eso el coach reconoce la copia correcta sin ver datos de personas. Alternativa: solo la fecha; dos copias de días distintos se parecen demasiado.
16. **Cuando termina.** Recomendado: **«Datos restaurados. La app se está reiniciando…» y nada más**, porque la ventana se cierra sola. Alternativa: pedir que el coach cierre y abra la app; si no lo hace, queda trabajando con una conexión cerrada.

**T-42**

17. **Dependencia nueva y justificación.** Recomendado: **`better-sqlite3-multiple-ciphers` 13.2.0** (MIT, mismo autor de la actual, ya probada en el spike S2 con Node 24 y Electron 45): es lo que permite cifrar sin otro componente. Reemplaza a `better-sqlite3` en vez de sumarse (un solo binario). Alternativa: cifrar los campos desde la app; deja la base legible y complica cada consulta.
18. **Nombre en los imports.** Recomendado: **usar el nombre real en los 33 archivos**, en un commit mecánico aparte: nadie debe creer que usa SQLite sin cifrar. Alternativa: un alias en `package.json` (`"better-sqlite3": "npm:better-sqlite3-multiple-ciphers@13.2.0"`): cero cambios de imports, pero esconde qué librería corre.
19. **Esquema de cifrado.** Recomendado: **SQLCipher 4**, documentado y que se puede leer con herramientas libres si algún día hay que rescatar datos con la clave y sin la app. Alternativa: ChaCha20, el valor por defecto de la librería; sin herramientas libres que lo abran. El implementador confirma con una prueba que el esquema elegido funciona con `VACUUM INTO` y con WAL; si no, se detiene y avisa.
20. **Qué hace T-42 con los datos de hoy.** Recomendado: **nada**: siguen sin cifrar hasta T-44 (que pide la contraseña y guarda la clave protegida). Alternativa: cifrar ya con una clave fija; es dejar la llave puesta, peor que no cifrar porque da una seguridad falsa (ADR 0002).
21. **La clave en esta tarea.** Recomendado: **un tipo `DatabaseKey` de 32 bytes que `openDatabase` recibe**; T-43 y T-44 deciden cómo se obtiene. Alternativa: una contraseña de texto; la derivación de la clave es de T-43.
22. **Error de clave incorrecta.** Recomendado: **un solo error, `wrong-key-or-corrupt`**, porque SQLite no distingue una clave mala de un archivo dañado. T-44 decide qué le dice al coach. Alternativa: intentar adivinar la causa; sería inexacto.
23. **Cómo se prueba «la app instalada».** Recomendado: **`dist\win-unpacked` y el mismo ejecutable corrido como Node** (`ELECTRON_RUN_AS_NODE=1`) contra el módulo empaquetado, más la instalación real a cargo de Gabriel. Prueba lo que importa (que el binario cifrado carga dentro del paquete) sin escribir código de producto para activar el cifrado. Alternativa: agregar una opción de desarrollo para abrir con clave; código que se escribe para borrarlo después.

**Plan**

24. **Orden y paralelismo.** Recomendado: **primera tanda T-39 y T-40 (pista A en `C:\dev\coachapp`, pista B en un worktree); segunda tanda T-41 y T-42**. T-39 es solo interfaz y T-40 solo proceso principal, así que no se pisan. T-41 espera a T-39 y T-40 (usa su pantalla y sus canales), y T-42 espera a que T-40 esté integrada, porque el cambio mecánico de imports toca archivos que T-40 usa. Alternativa: T-42 en la primera tanda; el cambio de imports chocaría con los archivos nuevos de T-40.

---

## Plan de implementación en paralelo

Lo usa el planificador para delegar en el `implementador` y el `verificador`. Dos pistas por tanda, un implementador por pista. Ninguna tarea tiene migración.

### Paso 0, antes de lanzar nada

1. Gabriel aprueba esta ficha y sus decisiones (o las cambia), lo que incluye la dependencia nueva de T-42.
2. El planificador integra esta ficha sola, en un PR de docs (`docs/ficha-t39-a-t42`), para que las pistas partan de un `main` que la tiene y ningún implementador la commitee.
3. Se crea el worktree de la pista B de la primera tanda: `C:\dev\coachapp-t40` (C mayúscula) desde `origin/main` actualizado, con `npm ci` y `node node_modules/electron/install.js`.

### Las pistas

| Tanda | Pista | Carpeta | Orden | Verificador |
|---|---|---|---|---|
| 1 | A | `C:\dev\coachapp` | T-39 | después de la tarea |
| 1 | B | `C:\dev\coachapp-t40` | T-40 (PR 1) → T-40 (PR 2) | después de cada PR |
| 2 | A | `C:\dev\coachapp` | T-41 | después de la tarea |
| 2 | B | `C:\dev\coachapp-t42` (worktree nuevo, con su propio `npm ci`) | T-42 | después de la tarea |

- **T-41 empieza cuando T-39 y T-40 (los dos PR) están integradas.**
- **T-42 empieza cuando T-40 está integrada.** Se crea su worktree desde `origin/main` actualizado y se borra `C:\dev\coachapp-t40`.
- En cada tanda, una pista avanza sin esperar a la otra.

### Qué archivos toca cada tarea

| Tarea | Archivos que puede tocar | No toca |
|---|---|---|
| T-39 | `src/renderer/src/App.tsx` (y su CSS), `src/renderer/src/backup/`, íconos, `tests/backup-view.test.ts` | `src/main/`, `src/shared/` |
| T-40 | `src/main/restore/`, `src/main/backup/rules.ts` (solo agregar la función de numeración), `src/shared/restore.ts`, `src/shared/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts`, sus pruebas | `src/renderer/`, `src/main/db/` |
| T-41 | `src/renderer/src/backup/` (agregar `RestorePanel` y `restore-view.ts`; en `BackupScreen.tsx` solo agregar la sección), íconos, `tests/restore-view.test.ts` | `src/main/`, `src/shared/` |
| T-42 | `package.json`, `package-lock.json`, `electron-builder.config.ts`, `src/main/db/` (`open.ts`, `startup-error.ts`), los imports de `better-sqlite3` en `src/` y `tests/`, `docs/pruebas/T-42-cifrado-empaquetado.md`, `tests/db-encryption.test.ts` | pantallas, canales, reglas de negocio |

Los únicos archivos que T-39 y T-40 pueden tocar a la vez son los íconos (T-39 agrega `hard-drive`; T-40 no necesita ninguno), así que no hay cruces. En la segunda tanda, T-41 agrega íconos y T-42 no. Si un implementador necesita tocar un archivo fuera de su fila, se detiene y avisa al planificador.

### Puntos de integración

1. **T-39 y T-40** pueden integrarse en cualquier orden: no comparten archivos.
2. **Antes de lanzar T-41**: T-39 y T-40 integradas y `C:\dev\coachapp` actualizado desde `origin/main`.
3. **Antes de lanzar T-42**: T-40 integrada y su worktree creado desde `origin/main` actualizado.
4. **T-41 y T-42** pueden estar abiertas a la vez: no comparten archivos.
5. Antes de cada merge: CI en verde, verificador sin hallazgos abiertos y Gabriel explica el cambio.

### Pruebas manuales en paralelo

- Las carpetas comparten `%APPDATA%\coachapp-dev`: las pruebas manuales de los implementadores van con el lanzador de Playwright y `appData` temporal, nunca con `npm run dev` ni `npm run dev:ficticio`.
- Ningún implementador restaura sobre `datos.db` real ni usa carpetas reales de Gabriel: solo carpetas temporales.
- Las pruebas de Vitest se corren desde PowerShell en la carpeta de cada pista, con C mayúscula.
- T-42 es la única que corre `npm run instalador`; el instalador queda en `dist\` (ignorada por git) y Gabriel lo instala a mano.

### Al cerrar

- Apunte de cada tarea en `docs/apuntes/` (T-40 al cerrar su PR 2).
- Marcar T-39 a T-42 como integradas en `docs/plan.md` y `docs/plan_crm.json`, en un PR de docs, con las decisiones que tocan otras tareas: **T-43 y T-44** reciben el tipo `DatabaseKey` y el error `wrong-key-or-corrupt`; **T-46** cambia `writeVerifiedCopy`, la comprobación de la copia de T-40 y la copia previa a migrar para abrir con clave; **T-49** instala el instalador candidato; **T-51** usa `restore:chooseFile` en la otra computadora.
- Actualizar el CLAUDE.md (stack: «SQLite local con better-sqlite3» y el mapa del código, que no lista `src/main/backup/`) y el ADR 0002.
- Borrar los worktrees de la tanda.

## Riesgos

- **Perder los datos al restaurar:** la copia de los datos actuales se hace y se comprueba antes de reemplazar, el reemplazo es un renombre, y el verificador de T-40 ataca cada paso.
- **Aplicar un WAL viejo a la base nueva:** el reemplazo borra `-wal` y `-shm`; hay una prueba que lo fija.
- **El reinicio no funciona en el build:** se prueba con el build de Playwright antes de dar por buena T-40; el plan B es cerrar la app y pedir que se abra de nuevo.
- **La librería cifrada no carga empaquetada:** T-42 lo comprueba en `win-unpacked` antes de integrar; si falla, no se integra y se revisa el ADR 0002 (riesgo del plan).
- **Un cambio mecánico de imports que se mezcla con otros:** va en un commit aparte y T-42 sale después de T-40.
- **Datos personales o rutas en logs:** el motor y los canales no registran rutas ni nombres; el verificador lo busca.
- **Un `.parcial` o `.restaurando` que se confunde con datos:** nunca se usa; solo se borra el propio de un intento anterior.
- **Que T-40 crezca:** dos PR (decisión 13); si uno pasa de 400 líneas sin pruebas, se detiene y se avisa.
- **Conflictos entre pistas:** tabla de archivos de arriba; lo que esté fuera de su fila se consulta antes.
