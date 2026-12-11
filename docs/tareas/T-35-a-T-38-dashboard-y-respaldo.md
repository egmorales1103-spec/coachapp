# Ficha de tarea — T-35 a T-38: dashboard y respaldo diario

Estado: **aprobada (11 dic 2026), con las 17 decisiones recomendadas** · CRM: CD-T-35, CD-T-36, CD-T-37 y CD-T-38 en `docs/plan_crm.json` · Entregas 2 (T-35, T-36) y 3 (T-37, T-38) · Revisión humana: **sí** en T-35 (dinero), T-37 y T-38 (respaldo); no en T-36

Una sola ficha para cuatro tareas, con un plan de implementación en dos pistas paralelas al final: **A, dashboard** (T-35 → T-36) y **B, respaldo** (T-37 → T-38). Cada tarea conserva su propio alcance, criterios, verificación y PR; ninguna se mezcla con otra en una rama.

| Tarea | Qué entrega | Tamaño | Verificador (plan) | Depende de | Estado de sus dependencias |
|---|---|---|---|---|---|
| T-35 | Los cinco datos del dashboard y su canal de solo lectura | M | **sí** | T-14, T-34, D23 | integradas |
| T-36 | Pantalla del dashboard, con estado vacío y error sin montos a medias | S | no | T-35 | **T-35 no** |
| T-37 | Reglas puras de copias: nombre con fecha, una por día de uso y cuáles se conservan | S | **sí** | T-06, D30 | integradas |
| T-38 | Elegir carpeta y respaldar al abrir; comprobar la copia nueva antes de quitar una vieja | M, en dos PR (decisión 13) | **sí** | T-37 | **T-37 no** |

Como en T-31 a T-34, las cuatro pasan por el verificador aunque el plan diga «no» (pedido de Gabriel del 3 dic 2026).

Ninguna de las cuatro crea migraciones, agrega dependencias ni depende de D17, D18 o D32. T-38 guarda la carpeta elegida **fuera de la base** para no necesitar una migración (decisión 10).

---

## T-35 — Calcular los cinco datos del dashboard y su canal de solo lectura

### Objetivo

Un canal de solo lectura que devuelve los cinco datos de D13 con «hoy» local: **ingresos del mes**, **por cobrar**, **vencido**, **leads nuevos del mes** y **seguimientos atrasados**. Los montos salen de la misma lectura de cobros que usa `charges:list`, así que dashboard y lista de cobros nunca opinan distinto. No cambia nada.

### Punto de entrada

- `src/main/charges/list.ts` (T-28a): la selección de filas y el estado calculado con `chargeStatus`; `src/main/charges/totals.ts`: `sumChargeAmounts` (acordado al cerrar T-28).
- `isFollowUpOverdue` de `src/shared/rules/follow-up.ts` (T-14): **la única regla de «atrasado»**.
- `readToday` de `src/main/handler-input.ts`; `localToday` de `src/main/clock.ts`; utilidades de fecha de `src/shared/rules/date.ts`.
- `src/main/dev/fictitious-data.ts` y `tests/fictitious-data.test.ts` (T-34): dos datos nuevos (decisión 3).
- Canal nuevo en `src/shared/ipc.ts`, `src/main/index.ts` y `src/preload/index.ts`.
- Pruebas: archivo nuevo `tests/dashboard.test.ts`; `tests/fictitious-data.test.ts`.

### Alcance

Entra:
- **`dashboard:get`** (sin entrada) → `getDashboard` en `window.api`. Devuelve:
  - `today` y `month` (`AAAA-MM`);
  - `income`: `count`, `totalCents`, `currency` de los cobros con `paid_on` dentro del mes de «hoy» (D13: por fecha de pago);
  - `receivable`: `count`, `totalCents`, `currency` de los cobros pendientes **y vencidos** (decisión 1), igual que el filtro `por-cobrar` de `charges:list`;
  - `overdue`: `count`, `totalCents`, `currency` de los vencidos, igual que el filtro `vencido`;
  - `newLeads`: `count` de contactos con `created_on` dentro del mes de «hoy», en cualquier etapa actual (decisión 2);
  - `overdueFollowUps`: `count` de contactos con su próximo seguimiento atrasado según `isFollowUpOverdue` (los perdidos no cuentan, D23);
  - `contactCount`: cuántos contactos hay en total, para que T-36 decida el estado vacío (decisión 6).
- **Una sola lectura de cobros** para los tres montos (decisión 4): se extrae de `list.ts` una función que devuelve las filas con su estado calculado, y la usan `listChargesHandler` y el dashboard. Las respuestas de `charges:list` no cambian.
- Todo se lee dentro de **una transacción de lectura**, para que los cinco datos salgan de la misma foto de la base.
- Si algo falla, el canal devuelve solo el error, **nunca datos parciales** (ficha de arranque: «no muestra montos a medias»).
- **Conjunto ficticio** (decisión 3): un lead nuevo creado con el «hoy» real y un pago con fecha de «hoy» del cobro vencido más antiguo de Gabriela (plan Mensual, 2 500 000 céntimos). Se actualiza la tabla de totales a mano en `tests/fictitious-data.test.ts`.
- Errores: `today-invalid` (el de `readToday`) y `dashboard-load-failed`. Mensajes en español, sin nombres ni montos.

No entra:
- La pantalla (T-36).
- Datos de otros meses, comparaciones o gráficos.
- Avisar en el dashboard que el reloj retrocedió: ya lo avisa el aviso de generación (T-25), y `charges:list` tampoco lo hace.
- Guardar nada: ni caché ni fecha de la última consulta.

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- El canal no escribe: el conteo de cambios de SQLite (`total_changes()`) es igual antes y después.

Caso normal
- **Conjunto ficticio con «hoy» = 2026-12-07** (después de correr `generateMissingCharges`), en cantidad y céntimos. Los valores son los de la tabla de T-34 con los dos datos nuevos; el implementador los vuelve a calcular a mano y, si no le dan, se detiene y avisa:

  | Dato | Cantidad | Céntimos |
  |---|---|---|
  | Ingresos de diciembre | 1 | 2 500 000 |
  | Por cobrar (incluye vencidos) | 21 | 58 500 000 |
  | Vencido | 19 | 52 000 000 |
  | Leads nuevos de diciembre | 1 | — |
  | Seguimientos atrasados | 1 | — |

  En `charges:list`: pagado 3 y 9 000 000; anulado 1 y 4 000 000; todos 25 y 71 500 000.
- **Una prueba confirma que dashboard y lista coinciden** (contrato del plan): `receivable` = `count`/`totalCents` de `charges:list` con `por-cobrar`; `overdue` = con `vencido`; `income` = la suma de las filas de `pagado` con `paid_on` en el mes.
- Pago del último día del mes anterior: no cuenta en ingresos; pago del día 1: sí.
- Pago anulado: no cuenta en ingresos y su cobro vuelve a por cobrar.
- Cobro anulado: no cuenta en ninguno de los tres montos.
- Contacto creado el mes anterior que reingresa este mes: **no** es lead nuevo (D23). Contacto creado este mes que ya es cliente: **sí**.
- Seguimiento vencido de un perdido: no cuenta; de un cliente o ex cliente: sí; sin fecha o con fecha de hoy: no.
- El mes se toma de «hoy»: el 31 de enero y el 1 de febrero dan meses distintos.

Dato inválido o faltante
- Base vacía: los cinco datos en cero, `contactCount` 0 y moneda CRC; no es un error.
- «Hoy» inválido: `today-invalid`, sin leer nada.
- Un cobro con estado imposible (pagado y anulado a la vez, forzado en la prueba quitando la restricción): `dashboard-load-failed`, sin ningún dato.

Servicio externo caído
- Con otro programa escribiendo, el dashboard muestra lo último guardado, completo (la base está en WAL y ese bloqueo no impide leer). Si el archivo no se puede leer: `dashboard-load-failed`, sin datos parciales. (Reescrito el 11 dic 2026 por hallazgo del verificador; antes pedía fallar enseguida ante cualquier bloqueo.)

### Verificación

- `npm run verificar` con la salida real en el PR.
- Pruebas automáticas de cada criterio con «hoy» inyectado.
- Verificador independiente con solo la ficha: busca un caso en que el dashboard y `charges:list` den distinto, un borde de mes mal contado, un reingreso contado como lead nuevo, datos parciales en un error y cualquier escritura.
- Manual: por `window.api.getDashboard` con Playwright y `appData` temporal, con el conjunto ficticio.

### Entrega

- Rama `feat/datos-del-dashboard`, PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar.

---

## T-36 — Pantalla del dashboard

### Objetivo

Una sección nueva, **Inicio**, que muestra los cinco datos de T-35 en tarjetas. Es lo primero que ve el coach al abrir la app (decisión 7). Sin datos muestra un estado vacío; si la lectura falla, un aviso claro y **ningún número**.

### Punto de entrada

- `src/renderer/src/App.tsx`: sección nueva `dashboard`, primera en la navegación y la inicial.
- Carpeta nueva `src/renderer/src/dashboard/`: `DashboardScreen.tsx`, `DashboardScreen.module.css` y `dashboard-view.ts` (funciones puras).
- Componentes existentes: `EmptyState`, `Notice`, `Button`, `Icon`, `Amount` y `money-format.ts`.
- `window.api.onGenerationReport` (T-25) para recargar cuando cambia el día (decisión 8).
- Pruebas: archivo nuevo `tests/dashboard-view.test.ts`.

### Alcance

Entra:
- Cinco tarjetas, en este orden: **Ingresos de {mes}** (monto y «N pagos»), **Por cobrar** (monto, «N cobros» y la aclaración «incluye vencidos»), **Vencido** (monto y «N cobros»), **Leads nuevos de {mes}** (número) y **Seguimientos atrasados** (número).
- Encabezado con la fecha: «Datos al 7 de diciembre de 2026». Mes en palabras: «diciembre».
- Estados: **cargando** (sin números ni ceros), **vacío** (`contactCount` 0: `EmptyState` «Todavía no hay contactos» con botón «Ir a Contactos»), **error** (`Notice` con el mensaje del canal y botón «Reintentar»; no se muestra ninguna tarjeta) y **con datos** (con ceros si corresponde).
- Recarga al entrar a la sección, al apretar «Reintentar» y cuando llega un informe de generación (cambio de día con la app abierta).
- Texto en `dashboard-view.ts`: singular y plural («1 pago», «3 pagos»), mes y fecha en español, con pruebas.

No entra:
- Que las tarjetas lleven a Cobros o Seguimientos con el filtro puesto (propuesta para después; cambia `ChargesScreen`).
- Gráficos o comparación con otros meses.
- Cambiar el canal (si falta algo, se detiene y avisa).

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Usa solo `getDashboard` y `onGenerationReport`; no toca `src/main/` ni `src/shared/`.
- La app abre en Inicio; las demás secciones siguen funcionando igual.

Caso normal
- Con el conjunto ficticio y «hoy» = 2026-12-07, las cinco tarjetas muestran los valores de la tabla de T-35, con el formato de colones de `formatMoney`.
- Volver a Inicio después de registrar un pago en Cobros muestra los montos nuevos.

Dato inválido o faltante
- Base vacía: estado vacío, sin tarjetas en cero.
- Contactos pero ningún cobro: tarjetas con ceros, sin estado vacío.

Servicio externo caído
- El canal devuelve error: aviso con el mensaje y «Reintentar»; ninguna tarjeta ni número visible. Al reintentar con éxito, aparecen las cinco juntas.
- Mientras carga no se ve ningún número (ni ceros que parezcan reales).

### Verificación

- `npm run verificar` con la salida real en el PR.
- Pruebas de `dashboard-view.ts` (textos, plurales, fechas, elección de estado).
- Verificador con solo la ficha: busca números visibles durante la carga o con error, y textos que no coinciden con el canal.
- Manual con Playwright: captura de los cuatro estados (cargando, vacío, error forzado y con datos) y prueba de teclado (Tab llega a «Reintentar» e «Ir a Contactos»).

### Entrega

- Rama `feat/pantalla-dashboard`, PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar.

---

## T-37 — Reglas puras de copias

### Objetivo

Funciones puras, sin disco, que deciden **cómo se llama cada copia**, **si hoy toca una copia diaria** y **cuáles copias viejas se pueden quitar**, para los tres tipos de D1 y D30: diaria, previa a migrar y previa a restaurar. T-38 y T-40 solo las aplican.

### Punto de entrada

- `src/main/db/premigration-copy.ts` (T-06): el nombre actual de la copia previa a migrar (`datos.db.desde-v{N}-{AAAA-MM-DD}.bak`, con `-2`, `-3`… si se repite) y su sufijo `.parcial`.
- `parseIsoDate` y utilidades de `src/shared/rules/date.ts`; `DATA_FOLDER` de `src/shared/app-config.ts`.
- Archivo nuevo `src/main/backup/rules.ts`. Pruebas: archivo nuevo `tests/backup-rules.test.ts`.

### Alcance

Entra:
- **Nombres** (decisión 9):
  - diaria: `coachapp-respaldo-AAAA-MM-DD.db`, armado con `DATA_FOLDER` (no cambia si cambia el nombre visible de la app);
  - previa a migrar: el nombre que ya usa T-06, sin cambiarlo;
  - previa a restaurar (para T-40): `datos.db.antes-de-restaurar-AAAA-MM-DD.bak`, con `-2`, `-3`… si se repite.
- `dailyBackupName(date)` y `preRestoreCopyName(date, sequence)`.
- `parseCopyName(name)`: devuelve tipo, fecha y número de repetición, o «no es una copia». Solo acepta el nombre exacto, en minúsculas y con una fecha que exista; todo lo demás (otros archivos del coach, `.parcial`, mayúsculas, fechas imposibles) es «no es una copia».
- `needsDailyBackup(names, today)`: sí, si entre los nombres no hay una copia diaria con la fecha de hoy.
- `copiesToRemove(names, kind, { keep, keepName, isDevelopment })`: los nombres que sobran de ese tipo, ordenados de la más vieja a la más nueva por fecha, versión de origen (solo las previas a migrar) y repetición, todo sacado del nombre (nunca por fecha del archivo). Se conservan las últimas `keep` (10 diarias; 3 previas a restaurar en la carpeta de datos, D30). Las previas a migrar son la excepción: se conserva la más reciente de cada una de las últimas `keep` versiones de origen (regla de T-38, 11 dic 2026) y **nunca** `keepName`, la copia recién hecha, aunque su fecha sea anterior a otras (reloj atrasado). En desarrollo devuelve siempre una lista vacía (D30). **Reloj atrasado** (aprobado el 11 dic 2026): si alguna copia del mismo tipo tiene fecha posterior a la de `keepName`, o `keepName` no es un nombre de copia de ese tipo, no se quita ninguna.
- Constantes `DAILY_BACKUPS_KEPT = 10` y `FOLDER_COPIES_KEPT = 3`.

No entra:
- Leer, escribir o borrar archivos (T-38, T-40).
- El archivo de clave que acompañará a cada copia cuando llegue el cifrado (T-46). Las reglas ignoran cualquier otra extensión, así que T-46 puede agregarlo sin cambiar lo de hoy.
- Cambiar el nombre de las copias previas a migrar.

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Funciones puras: sin `fs`, sin `Date` actual (la fecha entra como parámetro).

Caso normal
- `dailyBackupName('2026-12-11')` = `coachapp-respaldo-2026-12-11.db`, y `parseCopyName` lo lee de vuelta.
- El nombre previo a migrar que genera T-06 hoy, con y sin `-2`, se reconoce como copia previa a migrar.
- 12 diarias: se quitan las 2 más viejas. 10 o menos: ninguna.
- 5 previas a restaurar con `keep` 3: se quitan las 2 más viejas; las diarias de la misma lista no se tocan. (Las previas a migrar se podan por versión de origen, no por cantidad: ver T-38.)
- Misma fecha con `-2` y `-3`: la de mayor repetición es la más nueva.
- `needsDailyBackup`: no, si ya hay una de hoy; sí, si solo hay de otros días o solo un `.parcial` de hoy.

Dato inválido o faltante
- Nombres ajenos (`foto.jpg`, `Coachapp-respaldo-2026-12-11.db`, `coachapp-respaldo-2026-02-30.db`, `coachapp-respaldo-2026-12-11.db.parcial`): «no es una copia» y nunca están en la lista para quitar.
- Lista vacía: ninguna para quitar; sí toca la diaria.
- `keep` no entero o menor que 1: error de programación (lanza), no se quita nada.

Servicio externo caído
- No aplica: son funciones puras. Los casos de disco van en T-38.

Además
- Reloj atrasado: con la copia recién hecha fechada 2026-11-01 entre 10 copias de diciembre, no se quita ninguna. Una copia de otro tipo con fecha futura no frena la poda.
- En desarrollo: ninguna para quitar, con cualquier cantidad.

### Verificación

- `npm run verificar` con la salida real en el PR.
- Pruebas de cada criterio, incluidas listas desordenadas y con nombres repetidos.
- Verificador independiente con solo la ficha: intenta que la regla marque para quitar un archivo ajeno, la copia recién hecha o una de otro tipo, y que el orden dependa de algo que no sea la fecha del nombre.

### Entrega

- Rama `feat/reglas-de-copias`, PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar.

---

## T-38 — Elegir carpeta y respaldar al abrir

### Objetivo

El coach elige una carpeta; desde ahí, **cada día de uso** la app guarda una copia completa de los datos en esa carpeta, **comprueba que la copia sirve** y solo entonces quita las que sobran. Si la carpeta no está o la copia falla, lo informa y la copia anterior se conserva. Además, quita las copias previas a migrar que sobran (D30).

### Punto de entrada

- `src/main/db/premigration-copy.ts` (T-06): `VACUUM INTO` a un `.parcial`, comprobación de integridad y versión, y renombre. Se extrae a un módulo común (decisión 11).
- `src/main/backup/rules.ts` (T-37).
- `src/main/index.ts`: arranque (`openDatabase`, `generateChargesAndKeepReport`) y vigilante del día.
- `dialog.showOpenDialog` de Electron, solo en el proceso principal.
- Carpeta nueva `src/main/backup/`; canales nuevos en `src/shared/ipc.ts`, `src/main/index.ts` y `src/preload/index.ts`.
- Pruebas: archivos nuevos `tests/backup-daily.test.ts`, `tests/backup-settings.test.ts` y `tests/backup-handlers.test.ts`; `tests/db-premigration-copy.test.ts` debe seguir pasando sin cambios en lo que comprueba.

### Alcance

Entra, **PR 1: copia diaria** (sin canales ni pantalla):
- `writeVerifiedCopy(db, targetPath)`: el procedimiento de T-06 (escribir `.parcial`, comprobar con `integrity_check` y `user_version`, renombrar, y borrar solo su propio `.parcial` si falla), extraído y usado por la copia previa a migrar y por la diaria. Destino siempre como parámetro de SQL.
- Ajuste guardado en `respaldo.json` en la carpeta de datos (decisión 10): `{ "version": 1, "folder": "C:\\..." }`. Se escribe a un temporal y se renombra; se valida al leer. Ilegible o con otra forma: se trata como «sin carpeta» y no se sobrescribe hasta que el coach elija otra.
- `runDailyBackup(db, { settingsPath, today, isDevelopment })`, en orden:
  1. sin carpeta elegida: `no-folder`;
  2. carpeta que no existe o no es carpeta (por ejemplo, la USB no está): `folder-missing` (D30: se avisa y se reintenta al abrir);
  3. si `needsDailyBackup` dice que no: `already-today`, sin escribir nada;
  4. si quedó un `.parcial` de hoy con el nombre exacto (corte de luz), se borra solo ese;
  5. `writeVerifiedCopy`; si falla: `backup-failed`, con un mensaje que nombra espacio en disco, permisos o archivo abierto, y **no se quita ninguna copia**;
  6. solo con la copia nueva comprobada, `copiesToRemove` de las diarias con `keepName` = la nueva, y se borran esas; si un borrado falla, la copia nueva sigue valiendo y el resultado es `created` con `pruneFailed: true`.
- Arranque: después de abrir la base y **antes** de generar los cobros del día (la copia guarda lo que el coach dejó). También cuando el vigilante detecta un día nuevo, antes de generar (decisión 12), sin cambiar `day-watcher.ts`: se agrega en la función `generate` que le pasa `index.ts`.
- Una falla del respaldo **nunca** impide abrir la app.
- Con el conjunto ficticio no se respalda: el resultado es `disabled-fictitious` (decisión 14).
- Número de repetición (aprobado el 11 dic 2026): quien nombra una copia usa el número más alto que exista para ese día (y esa versión) más 1, no el primer nombre libre, para que un número mayor siempre sea una copia más nueva. Vale para la previa a migrar aquí y para la previa a restaurar en T-40.
- Antes de renombrar el `.parcial` se comprueba que el destino no exista (en Windows, un archivo igual salvo mayúsculas se pisaría); `keepName` va sin ruta y a las reglas solo se les pasan archivos, no carpetas.
- Copias previas a migrar (regla cambiada el 11 dic 2026 por un hallazgo del verificador: cuatro arranques con una migración que fallaba borraban la copia que permitía volver al instalador anterior): se quitan las que sobran **solo después de que `runMigrations` terminó bien**; si la migración falla, no se quita ninguna (las copias se acumulan mientras siga fallando). Se conserva la copia más reciente de cada una de las últimas 3 versiones de origen distintas, más `keepName` (la nueva). Esto reemplaza «las últimas 3» de D30 para esta clase. Si falla el borrado, la apertura sigue.
- El último resultado se guarda en memoria para el canal del PR 2.

Entra, **PR 2: canales**:
- **`backup:getStatus`** → `getBackupStatus`: `folder` (o `null`), `lastBackupOn` (fecha de la copia diaria más nueva de la carpeta con fecha de hoy o anterior, o `null`; una copia con fecha futura, por un reloj adelantado, no cuenta, para que no esconda que los respaldos recientes fallan: aprobado el 11 dic 2026), `lastAttempt` (el resultado del punto anterior) y `today`.
- **`backup:chooseFolder`** → `chooseBackupFolder`: abre el diálogo de Windows **desde el proceso principal**; la interfaz nunca manda una ruta (decisión 15). Valida que la carpeta exista, que se pueda escribir (crea y borra un archivo de prueba) y que no sea la carpeta de datos ni esté dentro de ella; rechaza rutas de red `\\servidor\...` (decisión 16); al leer `respaldo.json`, una ruta de red escrita a mano, o la carpeta de datos o una subcarpeta suya, se ignora como si no hubiera carpeta, sin sobrescribir el archivo (aprobado el 11 dic 2026). Una subcarpeta cuyo nombre empieza por `..` cuenta como dentro de la carpeta de datos. Guarda el ajuste y corre `runDailyBackup` enseguida. Devuelve el estado nuevo.
- **`backup:runNow`** → `runBackupNow`: corre `runDailyBackup` otra vez (para el botón «Reintentar» de T-39) y devuelve el estado.
- Errores: `folder-not-chosen` (canceló el diálogo; no cambia nada), `folder-not-writable`, `folder-is-data-folder`, `folder-is-network`, `settings-save-failed` y los resultados de `runDailyBackup`. Mensajes en español; **la ruta no va en logs** (puede traer el usuario de Windows).

No entra:
- La pantalla de carpeta y estado (T-39) ni restaurar (T-40, T-41).
- El archivo de clave y el cifrado (T-42 a T-46).
- Copias más de una vez por día, o al cerrar la app.
- Borrar copias en desarrollo (D30).
- Copiar a la nube o a otra computadora.

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Nunca se borra un archivo que `parseCopyName` no reconozca, ni nada fuera de la carpeta elegida o de la carpeta de datos, ni se recorre una subcarpeta.
- Las pruebas usan carpetas temporales y fechas inyectadas; ninguna toca `%APPDATA%`.

Caso normal
- Primera apertura del día con carpeta elegida: aparece `coachapp-respaldo-{hoy}.db`, se abre de forma independiente, pasa `integrity_check` y tiene los mismos contactos y cobros que la base.
- Segunda apertura el mismo día: `already-today`, la carpeta queda igual (mismos archivos y fechas de modificación).
- Con 10 copias de días anteriores: queda la nueva y se quita la más vieja; quedan 10.
- Cambio de día con la app abierta: se hace la copia del día nuevo antes de generar sus cobros.
- Elegir carpeta: se guarda `respaldo.json`, se hace la copia de hoy y `getBackupStatus` la informa.
- Nueva copia previa a migrar con copias de 3 versiones anteriores: se conservan las últimas 3 versiones y se quita la más vieja. Base en v1 y migraciones `[1, 2, 3 que falla]`, con 4 arranques seguidos: la copia `desde-v1` sigue después de cada uno; y si luego una migración funciona, también sigue.

Dato inválido o faltante
- Sin carpeta elegida: `no-folder`, la app abre y genera cobros igual.
- `respaldo.json` dañado o con otra forma: `no-folder`, sin sobrescribirlo y sin caerse.
- Diálogo cancelado: `folder-not-chosen`, el ajuste anterior sigue.
- Carpeta de datos, una subcarpeta suya o una ruta de red: rechazada con su código, sin guardar.
- Archivos ajenos en la carpeta (`foto.jpg`, `coachapp-respaldo-2026-02-30.db`): siguen ahí después de quitar las que sobran.

Servicio externo caído
- Carpeta que ya no existe (USB desconectada): `folder-missing`, la app abre y al abrir de nuevo, con la carpeta de vuelta, se hace la copia.
- Disco lleno o carpeta de solo lectura (simulado en la prueba): `backup-failed`, no queda ningún `.parcial` y **las copias anteriores siguen todas**.
- Copia que no pasa la comprobación (forzada): `backup-failed`, sin renombrar y sin quitar ninguna anterior.
- Falla al borrar una copia vieja (archivo bloqueado): `created` con `pruneFailed: true`; la nueva vale.
- `.parcial` de hoy que quedó de un corte de luz: se reemplaza y la copia se hace.
- En desarrollo, con 15 copias: no se quita ninguna.

### Verificación

- `npm run verificar` con la salida real en cada PR.
- Pruebas automáticas de cada criterio con carpetas temporales, fecha inyectada y fallas simuladas.
- Verificador independiente con solo la ficha, después de cada PR: intenta que se borre un archivo ajeno o la copia recién hecha, que una falla deje un `.parcial` o quite una copia buena, que la interfaz logre escribir en una ruta que ella elige, y que la ruta aparezca en un log.
- Manual con Playwright y `appData` temporal: elegir carpeta (con el diálogo reemplazado en el lanzador), copia al abrir, segunda apertura sin copia, carpeta borrada entre aperturas y vuelta de la carpeta. Gabriel prueba una vez con una USB real: sacarla, abrir, ver el aviso en `getBackupStatus`, ponerla y abrir de nuevo.

### Entrega

- Rama `feat/respaldo-diario`: PR 1 «copia diaria» y PR 2 «canales» (rama `feat/canales-respaldo` desde `main` actualizado), cada uno de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar el PR 2.

---

## Decisiones de diseño (aprobadas el 11 dic 2026, las recomendadas)

**T-35**
1. **¿«Por cobrar» incluye los vencidos?** Recomendado: **sí**, como el filtro `por-cobrar` de `charges:list` y la tabla acordada al cerrar T-31 a T-34; la tarjeta lo dice («incluye vencidos»). Alternativa: solo pendientes; obliga a cambiar la tabla de totales y deja dos definiciones de «por cobrar» en la app.
2. **Qué es un lead nuevo.** Recomendado: **contacto creado en el mes de «hoy», en cualquier etapa actual**. Un reingreso no crea contacto, así que nunca cuenta (D23), y un lead que ya se convirtió sigue contando como nuevo de ese mes. Alternativa: solo los que hoy están en «lead»; un buen mes de ventas mostraría menos leads nuevos.
3. **Ingresos y leads nuevos en el conjunto ficticio.** Hoy todo el conjunto se carga 3 meses antes, así que esos dos datos darían 0 y el criterio 3 se cumpliría sin probar nada. Recomendado: **agregar un lead creado con el «hoy» real y un pago con fecha de hoy del cobro vencido más antiguo de Gabriela**, y actualizar la tabla de T-34 (por cobrar baja a 21; vencido a 19; pagado sube a 3). Alternativa: dejar el conjunto y cubrir esos dos datos solo con pruebas propias.
4. **Cómo se calculan los montos.** Recomendado: **reutilizar la misma lectura de filas de `charges:list`** (extraída a una función) y `sumChargeAmounts`, para que no puedan diferir. Alternativa: consultas `SUM` propias, más rápidas pero con una segunda definición de cada estado; con cientos de cobros la diferencia no se nota.
5. **Un canal o cinco.** Recomendado: **uno**, en una transacción de lectura: o llegan los cinco o ninguno, y así no hay montos a medias. Alternativa: un canal por dato; la pantalla tendría que juntar respuestas que pueden fallar por separado.
6. **Cuándo es «sin datos».** Recomendado: **cuando no hay ningún contacto** (`contactCount` 0). Con contactos y sin cobros se muestran ceros, que son datos reales. Alternativa: cuando los cinco dan cero; confundiría un mes flojo con una app sin usar.

**T-36**

7. **Dónde va el dashboard.** Recomendado: **sección «Inicio», primera en la navegación y la que se ve al abrir**: es el resumen del día. Alternativa: una sección más, al final; el coach tendría que buscarla.
8. **Cuándo se recarga.** Recomendado: **al entrar a la sección, con «Reintentar» y al llegar un informe de generación** (cambio de día). Alternativa: además, cada minuto; lee la base sin motivo.

**T-37**

9. **Nombre de la copia diaria.** Recomendado: **`coachapp-respaldo-AAAA-MM-DD.db`**, armado con `DATA_FOLDER`: se distingue en una carpeta compartida (una USB con otras cosas), se ordena por fecha a simple vista y no cambia si cambia el nombre de la app. Las copias previas a migrar conservan el nombre de T-06 para no dejar copias viejas sin reconocer. Alternativa: `respaldo-AAAA-MM-DD.db`; más corto, pero choca con respaldos de otros programas.

**T-38**

10. **Dónde se guarda la carpeta elegida.** Recomendado: **en `respaldo.json`, en la carpeta de datos, fuera de la base**: no necesita migración (que pide aprobación y va de a una) y restaurar una copia vieja no cambia la carpeta elegida. Alternativa: una columna en `app_state`, con la migración 5.
11. **Reutilizar la copia de T-06.** Recomendado: **extraer `writeVerifiedCopy` a `src/main/backup/` y que la copia previa a migrar la use**; un solo lugar sabe hacer una copia segura (y T-46 la cambia una sola vez para el archivo de clave). Toca código verificado de T-06: sus pruebas deben pasar sin cambiar lo que comprueban. Alternativa: copiar el procedimiento; dos lugares que pueden diferir.
12. **Copia al cambiar el día con la app abierta.** D1 dice «al abrir». Si el coach nunca cierra la app (suspende la computadora), pasaría días sin copia. Recomendado: **también en el cambio de día, en la función que `index.ts` le pasa al vigilante**, sin tocar `day-watcher.ts`. Alternativa: solo al abrir, como dice D1 al pie de la letra.
13. **Dos PR.** Recomendado: **PR 1 copia diaria y PR 2 canales**, en la misma pista y uno después del otro: cada uno se puede revisar y explicar solo, y el verificador ataca el borrado en el PR 1 sin el diálogo de por medio.
14. **Respaldo con datos ficticios.** `datos-ficticios.db` se recrea en cada arranque. Recomendado: **no respaldarlo** (`disabled-fictitious`); las pruebas usan una base normal en `appData` temporal. Alternativa: respaldarlo con otro nombre; llenaría la carpeta con copias que no sirven.
15. **Quién elige la ruta.** Recomendado: **solo el diálogo de Windows abierto desde el proceso principal**; la interfaz no puede mandar una ruta, así que un error o un ataque en la interfaz no logra escribir donde quiera. Alternativa: que la interfaz mande la ruta y el proceso principal la valide; más superficie para validar.
16. **Carpetas de red.** Las operaciones de archivo son síncronas y una ruta `\\servidor\...` caída puede congelar la app. Recomendado: **rechazarlas en el MVP**; OneDrive, Google Drive para escritorio y una USB funcionan porque tienen ruta local. Alternativa: aceptarlas y correr el respaldo en segundo plano; más complejo.

**Plan**

17. **Adelantar T-37 y T-38 en paralelo con el dashboard.** T-37 y T-38 son de la Entrega 3, pero no comparten reglas con T-35 y T-36, y el plan ya las pone en la pista A de esa entrega. Recomendado: **sí, en una segunda pista**, respetando el límite de 2 en curso. La demo de la Entrega 2 sigue siendo al integrar T-36. Alternativa: esperar a cerrar la Entrega 2.

---

## Plan de implementación en paralelo

Lo usa el planificador para delegar en el `implementador` y el `verificador`. Dos pistas, un implementador por pista. Ninguna tarea tiene migración.

### Paso 0, antes de lanzar nada

1. Gabriel aprueba esta ficha y sus decisiones (o las cambia).
2. El planificador integra esta ficha sola, en un PR de docs (`docs/ficha-t35-a-t38`), para que las dos pistas partan de un `main` que la tiene y ningún implementador la commitee.
3. Se crea el worktree de la pista B: `C:\dev\coachapp-t37` (C mayúscula) desde `origin/main` actualizado, con `npm ci` y `node node_modules/electron/install.js`. La pista A trabaja en `C:\dev\coachapp`.

### Las dos pistas

| Pista | Carpeta | Orden | Verificador |
|---|---|---|---|
| A, dashboard | `C:\dev\coachapp` | T-35 → T-36 | después de cada una |
| B, respaldo | `C:\dev\coachapp-t37` | T-37 → T-38 (PR 1) → T-38 (PR 2) | después de cada PR |

- **T-36 empieza cuando T-35 está integrada.**
- **T-38 empieza cuando T-37 está integrada**; cada PR de T-38 sale de `origin/main` actualizado, en el mismo worktree.

### Qué archivos toca cada tarea

| Tarea | Archivos que puede tocar | No toca |
|---|---|---|
| T-35 | `src/main/charges/list.ts`, archivo nuevo del dashboard en `src/main/dashboard/`, archivo nuevo de tipos en `src/shared/`, `src/main/dev/fictitious-data.ts`, `src/shared/ipc.ts`, `src/main/index.ts` (solo el registro del canal), `src/preload/index.ts`, sus pruebas | `src/renderer/`, `src/main/backup/`, `src/main/db/` |
| T-36 | `src/renderer/src/App.tsx` (y su CSS), `src/renderer/src/dashboard/`, íconos, `tests/dashboard-view.test.ts` | `src/main/`, `src/shared/` |
| T-37 | `src/main/backup/rules.ts`, `tests/backup-rules.test.ts` | Todo lo demás |
| T-38 | `src/main/backup/`, `src/main/db/premigration-copy.ts`, `src/main/db/open.ts`, `src/main/index.ts` (arranque, vigilante y registro de canales), `src/shared/ipc.ts`, `src/preload/index.ts`, `src/shared/` (tipos nuevos), sus pruebas | `src/renderer/`, `src/main/charges/`, `src/main/dev/` |

Archivos que las dos pistas tocan: **`src/shared/ipc.ts`, `src/preload/index.ts` y `src/main/index.ts`** (T-35 y T-38 PR 2 agregan canales; T-38 PR 1 cambia el arranque), además de `tests/support/`. Regla: **solo se agrega; no se reordena ni se reformatea lo que ya está**, y la segunda pista en integrarse hace rebase y conserva las líneas de las dos. Si un implementador necesita tocar un archivo fuera de su fila, se detiene y avisa al planificador.

### Puntos de integración

1. **T-35 y T-37** pueden integrarse en cualquier orden: no comparten archivos.
2. **T-35 y T-38 PR 1**: los dos tocan `src/main/index.ts` en lugares distintos (registro de canales y arranque). La segunda hace rebase.
3. **T-35 y T-38 PR 2**: los dos agregan canales a los tres archivos compartidos. La segunda hace rebase antes del merge. El rebase y `push --force-with-lease` los autoriza Gabriel (los subagentes no pueden).
4. **Antes de lanzar T-36**: T-35 integrada y `C:\dev\coachapp` actualizado desde `origin/main`.
5. Antes de cada merge: CI en verde, verificador sin hallazgos abiertos y Gabriel explica el cambio.

### Pruebas manuales en paralelo

- Las dos carpetas comparten `%APPDATA%\coachapp-dev`: las pruebas manuales de los implementadores van con el lanzador de Playwright y `appData` temporal, nunca con `npm run dev` ni `npm run dev:ficticio`.
- **T-38 no elige como carpeta de respaldo ninguna carpeta real de Gabriel** en las pruebas automáticas ni en las del implementador: solo carpetas temporales. La prueba con USB la hace Gabriel.
- Las pruebas de Vitest se corren desde `C:\dev\coachapp` o `C:\dev\coachapp-t37`, con C mayúscula.

### Al cerrar

- Apunte de cada tarea en `docs/apuntes/` (T-38 al cerrar su PR 2).
- Marcar T-35 a T-38 como integradas en `docs/plan.md` y `docs/plan_crm.json`, en un PR de docs, con las decisiones que tocan otras tareas: la tabla nueva de totales del conjunto ficticio; el nombre de la copia previa a restaurar y `writeVerifiedCopy` para **T-40**; `respaldo.json` y los tres canales para **T-39**; `writeVerifiedCopy` como el único lugar que **T-46** cambia para llevar el archivo de clave.
- Borrar el worktree `C:\dev\coachapp-t37`.

## Riesgos

- **Que el respaldo borre algo que no debe:** solo se borran nombres que `parseCopyName` reconoce, en una sola carpeta, después de comprobar la copia nueva, y nunca la recién hecha. Es lo primero que ataca el verificador de T-37 y de T-38.
- **Que una falla del respaldo impida abrir la app:** el respaldo nunca lanza hacia el arranque; una prueba lo fija.
- **Datos personales o rutas en logs:** la ruta de la carpeta puede traer el usuario de Windows; no se registra.
- **Que dashboard y lista de cobros opinen distinto:** comparten la misma lectura (decisión 4) y una prueba lo fija.
- **Totales a mano que dependen de la fecha:** las pruebas fijan «hoy» = 2026-12-07; en la app real coinciden solo en algunos días de diciembre, y eso es correcto.
- **Cambiar código verificado de T-06:** las pruebas de la copia previa a migrar deben pasar sin cambiar lo que comprueban.
- **Que T-38 crezca:** dos PR (decisión 13); si uno pasa de 400 líneas sin pruebas, se detiene y se avisa.
- **Conflictos entre pistas:** tabla de archivos de arriba; lo que esté fuera de su fila se consulta antes.
