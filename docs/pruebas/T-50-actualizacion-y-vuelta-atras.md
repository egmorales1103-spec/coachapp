# T-50: ensayo de actualización con datos y vuelta atrás

Fecha: 20 dic 2026, todo el recorrido entre las 13:01 y las 13:40, hora de Costa Rica. Máquina: la de desarrollo (Windows 11 Home 10.0.26300), usuario sin permisos de administrador.

> **Esta evidencia es del ensayo automático.** Falta el ensayo con los instaladores reales, que hace Gabriel (decisión 5). No se ejecutó ningún asistente de instalación: se probó el contenido extraído de cada instalador.

## Instaladores

| Versión | Ruta (fuera del repo) | Bytes | SHA-256 | Commit | Base |
|---|---|---|---|---|---|
| `0.1.1` | `C:\dev\coachapp-instaladores\0.1.1\CoachDesk Setup 0.1.1.exe` | 122 621 081 | `39cac5427aa3f8f5026cd0d063549fe433469ed800a04ba8690586ac3f4ce342` | `4e05f2c` (no se regeneró) | 4 |
| `0.1.2-ensayo.1` | `C:\dev\coachapp-instaladores\0.1.2-ensayo.1\CoachDesk Setup 0.1.2-ensayo.1.exe` | 122 621 084 | `1b207010279e84cda046f28a8ec3145cfe1f870fbc0337427924c49eb440ab95` | `95e5eda` | 5 |
| `0.1.2-ensayo.2` | `C:\dev\coachapp-instaladores\0.1.2-ensayo.2\CoachDesk Setup 0.1.2-ensayo.2.exe` | 122 621 207 | `97b2d13a913debc2f64ae592a288e2889e243261eb4fcb7d34ec63384fe9fe61` | `1e23ed6` | 4 (se deshace) |

- Cada carpeta tiene un `LEEME.txt` con el commit y el SHA-256.
- Los dos de ensayo salen de la rama local `ensayo/t-50-migracion-5`, que parte de `main` (`72559f0`) y **no se sube**.
- Los fusibles de los dos `CoachDesk.exe` de ensayo son iguales a los de 0.1.1: RunAsNode, EnableNodeOptionsEnvironmentVariable y EnableNodeCliInspectArguments apagados; EnableEmbeddedAsarIntegrityValidation y OnlyLoadAppFromAsar encendidos. **No se usó ninguna variante con los fusibles apagados.**
- `app.asar` extraído del instalador es igual al de `dist\win-unpacked` en los dos de ensayo, y al de T-65 en 0.1.1.

### Las dos migraciones 5

- `0.1.2-ensayo.1`: agrega `contacts.trial_label` y la llena con `'ensayo-' || id` en todos los contactos.
- `0.1.2-ensayo.2`: hace lo mismo y, si llenó al menos un contacto, lanza un error. Así una base nueva sigue abriendo y las pruebas que crean bases vacías no cambian.
- Las pruebas que migran datos existentes con la lista completa se pasaron a la lista hasta la 4, porque con ensayo.2 la migración 5 falla a propósito. El diff completo está al final.

`npm run verificar` en `1e23ed6` (punta de la rama de ensayo):

```
> biome check --error-on-warnings .
Checked 290 files in 514ms. No fixes applied.
 Test Files  84 passed (84)
      Tests  2897 passed (2897)
✓ built in 116ms
✓ built in 17ms
✓ built in 410ms
exit=0
```

En `95e5eda` (ensayo.1), antes del commit: 84 archivos, 2897 pruebas, typecheck, lint y build correctos.

## Cómo se hizo el ensayo automático

1. `7za x` de cada instalador en su propia carpeta temporal. «Instalar encima» se simula lanzando otro `CoachDesk.exe` sobre la misma carpeta de datos.
2. Cada `CoachDesk.exe` se lanza con `USERPROFILE` apuntando a una carpeta temporal, como en T-65. `%APPDATA%\coachapp` y `%APPDATA%\coachapp-dev` no se tocaron.
3. La interfaz se maneja con Automatización de UI de Windows y teclado, también los diálogos de Windows para elegir carpeta y archivo.
4. El conjunto ficticio se generó con `loadFictitiousData` del repo, en versión 4, en un archivo del scratchpad. Se restauró con «Buscar otra copia…».
5. Los totales se leen de una **copia** de la base, con la app cerrada, desbloqueando `datos.db.clave` con la contraseña o el código. Se usan las funciones de la app: `readListedCharges`, `getDashboardHandler` y `getContactHandler`. También se leyeron en pantalla.
6. Se comparan como JSON. La versión de la base y la columna de ensayo se comparan aparte, porque en el paso 4 cambian a propósito.

## Recorrido

Totales de control del paso 2 (conjunto ficticio después de la primera apertura del día):

| Dato | Valor |
|---|---|
| Contactos por etapa | lead 3 · contactado 2 · negociando 1 · cliente 4 · ex cliente 1 · perdido 1 (12) |
| Cobros por cobrar | 2 · ₡65 000 |
| Cobros vencidos | 19 · ₡520 000 |
| Cobros pagados | 3 · ₡90 000 |
| Cobros anulados | 1 · ₡40 000 |
| Membresías / planes | 5 / 3 |
| Dashboard | ingresos de diciembre ₡25 000 (1 pago) · por cobrar ₡585 000 (21) · vencido ₡520 000 (19) · leads nuevos 1 · seguimientos atrasados 1 |
| Fichas | Lucía Ficticia Mora, Andrés Ficticio Solís y Carmen Ficticia Rojas, completas |

| Paso | Versión | Qué pasó | Resultado |
|---|---|---|---|
| 0 | — | No aplica al ensayo automático: el perfil es una carpeta temporal nueva. En el ensayo real, Gabriel copia y aparta `%APPDATA%\coachapp`. | — |
| 1 | 0.1.1 | Crear la contraseña, elegir la carpeta de respaldo y restaurar el conjunto ficticio (versión 4, 12 contactos, 16 cobros, «Sin cifrar»). Reinicia y pide la contraseña. | Pasa |
| 2 | 0.1.1 | Totales de control (tabla de arriba). | Base 4 |
| 3 | 0.1.2-ensayo.1 | Otro ejecutable sobre la misma carpeta. | Pasa |
| 4 | 0.1.2-ensayo.1 | Abre con la misma contraseña, sin avisos. | **Iguales al paso 2**; base 5 con la columna llena |
| 5 | — | `datos.db.desde-v4-2026-12-20.bak` y `datos.db.desde-v4-2026-12-20.bak.clave` en la carpeta de datos. La copia abre en versión 4 con los totales del paso 2. | Pasa |
| 6 | 0.1.2-ensayo.1 | Contacto «Posterior a la actualización» y pago del cobro de Gabriela Ficticia Núñez de febrero. | 13 contactos, 5 pagos, ingresos ₡50 000 |
| 7 | 0.1.1 | Con la contraseña: «Tus datos fueron guardados por una versión más nueva de la aplicación. Instalá la versión más reciente para abrirlos; no se modificó nada.» Al tocar OK se cierra. Ningún archivo cambió (SHA-256 iguales antes y después). | Pasa |
| 8 | — | `datos.db` a una carpeta nueva. No había `-wal` ni `-shm`. `datos.db.clave` quedó en su lugar. | Pasa |
| 9 | 0.1.1 | Entra vacía: «Todavía no hay contactos». | Pasa |
| 10 | 0.1.1 | En Respaldo, fila «Antes de actualizar», versión 4, 12 contactos, 25 cobros. «Restaurar y reiniciar». | Pasa |
| 11 | 0.1.1 | 12 contactos y 4 pagos: el contacto y el pago del paso 6 no están. | **Iguales al paso 2** |
| 12 | 0.1.2-ensayo.2 | «No se pudo actualizar tu base de datos a la versión 5. El cambio se deshizo y tus datos quedaron como estaban. Si el problema sigue, avisá al soporte. Antes de intentarlo se guardó una copia de seguridad de tus datos en la misma carpeta.» `datos.db` con el mismo SHA-256. | Pasa |
| 13 | 0.1.2-ensayo.2 | Dos aperturas más, mismo mensaje. Copias `desde-v4` en la carpeta: 2, 3 y 4 (la del paso 5 más una por intento). | Se acumula una copia por intento |
| 14 | 0.1.1 | Abre sin restaurar nada. | **Iguales al paso 2** |

Los JSON de los pasos 2, 11 y 14, y el de la copia previa del paso 5, son idénticos byte a byte (SHA-256 `945a3075…d2c9c5`). El del paso 4 coincide en todo salvo la versión (5) y la columna de ensayo.

## Criterios de aceptación

### Caso normal

| Criterio | Estado | Evidencia |
|---|---|---|
| Los 15 pasos pasan en el ensayo automático | Cumple | Tabla de arriba |
| Los 15 pasos pasan con los instaladores reales | Pendiente | Lo hace Gabriel |
| Totales de los pasos 2, 4, 11 y 14 idénticos | Cumple | Comparación de JSON |
| Todas las copias y bases de la carpeta de datos cifradas | Cumple | Las 9 bases y copias (incluida la apartada y la diaria) dan `SQLITE_NOTADB` al abrirlas sin clave; ninguna empieza con `SQLite format 3` |
| Copia previa en una segunda carpeta, con otra clave, abre con su contraseña y, por separado, con su código | Cumple | Con Node, contraseña y código dan los totales del paso 2. Por la interfaz, en una instalación con otra contraseña: «Buscar otra copia…» la marca «Necesita la contraseña de ese día»; el campo «Contraseña o código de recuperación de esa copia» abre con el código y, en otro intento, con la contraseña. Restaurada, da los totales del paso 2 y la contraseña de esa instalación no cambia |
| Otra persona completa la vuelta atrás con los pasos escritos | Pendiente | Lo hace Gabriel con `docs/guia/volver-a-la-version-anterior.md` |

### Dato inválido o faltante

| Criterio | Estado | Evidencia |
|---|---|---|
| Saltarse el paso 8: avisa, no daña y se puede retomar | Cumple | Dos aperturas de 0.1.1 sin apartar: el mismo aviso y los mismos SHA-256. Después de apartar, el recorrido sigue normal |
| Copia previa sin su `.clave`, misma instalación | Abre | La lista la ofrece sin etiqueta y se restaura con la clave actual, que es la misma. Totales del paso 2 |
| Copia previa dañada (copia de prueba, 8 KB pisados) | Cumple | Aparece como «No se puede leer», con el botón Restaurar deshabilitado. Los datos no cambian |
| Copia diaria hecha por la versión nueva | Cumple | Aparece «Es de una versión más nueva de la app» con el botón deshabilitado |
| Contraseña cambiada con el código entre la actualización y la vuelta atrás | Cumple | Cambiada en 0.1.2-ensayo.1 con «Olvidé mi contraseña». En 0.1.1 los pasos 7 a 11 funcionan con la nueva. La copia previa se restauró dos veces: sin su `.clave` y con su `.clave` (que tiene la contraseña vieja). Ninguna pide la contraseña vieja, las dos dan los totales del paso 2 y después la contraseña vieja ya no abre la instalación |

### Servicio externo caído

| Criterio | Estado | Evidencia |
|---|---|---|
| Sin espacio para la copia previa | **No verificado** | Hace falta un disco chico (VHD o cuota) y eso pide administrador. No se cambió la app para simularlo |
| `datos.db` abierto en otro programa al actualizar | Cumple, con observación | Con bloqueo exclusivo desde PowerShell, 0.1.2-ensayo.1 muestra «No se pudo iniciar la app. No se pudo abrir el archivo de datos. Si el problema sigue, avisá al soporte; el archivo no se modificó.» y un botón Reintentar. No crea la copia previa ni toca la base. Al soltar el bloqueo y tocar Reintentar, migra con los totales del paso 2. Ver la observación 3 |
| Cerrar a la fuerza durante la migración | Cumple | Base de prueba con 300 012 contactos para tener tiempo de cortar. Tres cortes con `Stop-Process -Force`: a los 608 ms (durante la copia previa), a los 993 ms y a los 1163 ms (durante la migración). Quedan completos: 4, 4 y 5. Al reabrir, los tres llegan a Inicio con sus datos. Ver la falla 2 |
| La actualización que falla deja una línea en `errores.log` sin datos personales ni rutas | Cumple | Una por intento: `{"version":"0.1.2-ensayo.2","area":"startup","problem":"startup-failed","name":"MigrationError","code":"failed","place":"index.js:2789:86","repeated":0}` |
| Todo el recorrido sin internet | **No verificado** | Cortar la red pide administrador. Durante una sesión de 0.1.1 (Inicio, Contactos, Cobros y Respaldo) la app no abrió ninguna conexión TCP ni UDP |

### Decisión 4: la copia diaria vacía

Pasa en el paso 1, no en el 9: al elegir la carpeta con la base vacía, la app guarda enseguida la copia diaria del día, con 0 contactos. En el paso 9 ya había copia de ese día y no se agregó otra. En el ensayo real va a pasar lo mismo si se elige la carpeta el mismo día.

### Plan B de soporte (decisión 2)

Con la base apartada, renombrar `datos.db.desde-v4-2026-12-20.bak` como `datos.db` y abrir 0.1.1 da los totales del paso 2.

## Fallas y observaciones

Ninguna falla pierde datos. Cada una va en su propia tarea si Gabriel lo decide.

1. **Cada intento fallido suma una copia previa completa.** Los intentos de ensayo.2 dejaron 3 copias más, y nada las poda: la poda corre solo después de una migración que termina bien. Con una base real de varios MB y un coach que reintenta, se llena el disco. Se reproduce con los pasos 12 y 13.
2. **El `.bak.parcial` de una copia previa cortada no se limpia.** Al cortar durante la copia previa quedan `datos.db.desde-v4-2026-12-20-2.bak.parcial` (6 MB, cifrado) y su `-journal`. Al reabrir, la app numera la siguiente como `-3` y migra bien, pero el parcial queda para siempre: la poda solo reconoce nombres terminados en `.bak`. Se reproduce cortando a ~600 ms de tocar «Abrir» con una base grande.
3. **El mensaje con el archivo bloqueado no dice qué pasó.** «No se pudo abrir el archivo de datos» no menciona que otro programa lo tiene abierto, a diferencia del mensaje del dashboard. Es claro en que no se modificó nada y Reintentar funciona.
4. **La poda conserva solo la copia previa más nueva de cada versión.** Es la regla de T-06, no una falla. Si el coach actualiza, vuelve y actualiza otra vez, la primera copia previa se reemplaza por la nueva. Para la vuelta atrás no importa, porque la nueva es la que sirve.
5. **Una copia previa elegida con «Buscar otra copia…» aparece con «Fecha desconocida»** aunque el nombre tiene la fecha.

## Problemas del método, no de la app

- **Teclas perdidas.** Tres veces se perdieron caracteres al escribir con `SendKeys` («La contraseña no es correcta», «Escribí tu contraseña», «Llevás 11 de 20»). Se pasó a escribir de a un carácter y no volvió a pasar.
- **Aviso del diálogo de Windows.** Con `USERPROFILE` redirigido, el escritorio apunta a una carpeta que no existe y el diálogo muestra «Location is not available». Se cierra con Enter antes de escribir la ruta.
- **Un diálogo de carpeta eligió `C:\Users\egmor`.** Por ese aviso, la ruta no llegó a la barra de dirección y se pulsó «Select Folder» en la carpeta de usuario. La app guardó ahí `coachapp-respaldo-2026-12-20.db` y su `.clave` (datos ficticios cifrados, creados a las 13:25:34). Se movieron al scratchpad sin borrar nada; en la carpeta de usuario no quedó ninguno. La carpeta de esa corrida se corrigió en su `respaldo.json`. El guion ahora comprueba la barra de dirección y cancela si no coincide.
- **«Respaldar ahora» no hace otra copia si ya hay una del día.** Para tener una copia diaria hecha por la versión nueva, se cambió la carpeta de respaldo a una vacía.

## Pasos para el coach

Están en `docs/guia/volver-a-la-version-anterior.md`. El ensayo siguió esos pasos, con dos diferencias:

- los archivos se movieron con PowerShell y no con el Explorador;
- no se probaron **Windows + R** ni el menú **Ver → Mostrar → Extensiones de nombre de archivo**.

Gabriel los prueba tal como están escritos.

## Lo que queda para Gabriel

1. Paso 0: copiar `%APPDATA%\coachapp` entera a otro lado y apartarla.
2. Instalar `0.1.1` y hacer el recorrido completo, el mismo día, con los tres instaladores reales. Anotar los totales de los pasos 2, 4, 11 y 14.
3. Comprobar si el instalador deja poner `0.1.1` encima de `0.1.2-ensayo.1` (riesgo de la ficha). Si no deja, los pasos ya dicen «desinstalar primero».
4. Hacer la vuelta atrás leyendo solo `docs/guia/volver-a-la-version-anterior.md`.
5. Si tiene permisos de administrador, probar sin espacio en disco y sin internet.
6. Al cerrar, aprobar el borrado de los instaladores de ensayo, de las carpetas de datos que tocaron y de la rama local.

## Diff de la rama `ensayo/t-50-migracion-5`

Commits: `95e5eda` (ensayo.1) y `1e23ed6` (ensayo.2), sobre `72559f0`.

La migración 5 en `95e5eda`, la que funciona:

```ts
import type { Migration } from '../migrate';

const ADD_TRIAL_LABEL = `
ALTER TABLE contacts ADD COLUMN trial_label TEXT`;

const FILL_TRIAL_LABEL = `
UPDATE contacts SET trial_label = 'ensayo-' || id`;

export const addTrialLabel: Migration = {
  version: 5,
  description: 'columna de ensayo en contactos (T-50, nunca se integra)',
  up: (db) => {
    db.exec(ADD_TRIAL_LABEL);
    db.exec(FILL_TRIAL_LABEL);
  },
};
```

Diff de `main` a `1e23ed6`, código y versión:

```diff
diff --git a/package-lock.json b/package-lock.json
index 1f5bd64..681d8c0 100644
--- a/package-lock.json
+++ b/package-lock.json
@@ -1,12 +1,12 @@
 {
   "name": "coachapp",
-  "version": "0.1.1",
+  "version": "0.1.2-ensayo.2",
   "lockfileVersion": 3,
   "requires": true,
   "packages": {
     "": {
       "name": "coachapp",
-      "version": "0.1.1",
+      "version": "0.1.2-ensayo.2",
       "dependencies": {
         "better-sqlite3-multiple-ciphers": "13.2.0"
       },
diff --git a/package.json b/package.json
index b407ddd..568b321 100644
--- a/package.json
+++ b/package.json
@@ -1,6 +1,6 @@
 {
   "name": "coachapp",
-  "version": "0.1.1",
+  "version": "0.1.2-ensayo.2",
   "private": true,
   "description": "App de escritorio para entrenadores personales",
   "author": "Master Solution",
diff --git a/src/main/db/migrations/005-trial-label.ts b/src/main/db/migrations/005-trial-label.ts
new file mode 100644
index 0000000..fc71a79
--- /dev/null
+++ b/src/main/db/migrations/005-trial-label.ts
@@ -0,0 +1,24 @@
+import type { Migration } from '../migrate';
+
+const ADD_TRIAL_LABEL = `
+ALTER TABLE contacts ADD COLUMN trial_label TEXT`;
+
+const FILL_TRIAL_LABEL = `
+UPDATE contacts SET trial_label = 'ensayo-' || id`;
+
+export class TrialMigrationFailure extends Error {
+  constructor(filledContacts: number) {
+    super(`Falla de ensayo después de llenar ${filledContacts} contactos`);
+    this.name = 'TrialMigrationFailure';
+  }
+}
+
+export const addTrialLabel: Migration = {
+  version: 5,
+  description: 'columna de ensayo en contactos que falla al final (T-50, nunca se integra)',
+  up: (db) => {
+    db.exec(ADD_TRIAL_LABEL);
+    const filledContacts = db.prepare(FILL_TRIAL_LABEL).run().changes;
+    if (filledContacts > 0) throw new TrialMigrationFailure(filledContacts);
+  },
+};
diff --git a/src/main/db/migrations/index.ts b/src/main/db/migrations/index.ts
index a4c491e..393e274 100644
--- a/src/main/db/migrations/index.ts
+++ b/src/main/db/migrations/index.ts
@@ -3,6 +3,7 @@ import { createContacts } from './001-contacts';
 import { addContactDetails } from './002-contact-details';
 import { addPlansMembershipsCharges } from './003-plans-memberships-charges';
 import { addPaymentsVoidsClosing } from './004-payments-voids-closing';
+import { addTrialLabel } from './005-trial-label';
 
 /**
  * Lista oficial de migraciones, en orden. La primera (tablas del negocio) llega en T-07.
@@ -13,4 +14,5 @@ export const MIGRATIONS: readonly Migration[] = [
   addContactDetails,
   addPlansMembershipsCharges,
   addPaymentsVoidsClosing,
+  addTrialLabel,
 ];
```

Diff de `main` a `1e23ed6`, pruebas:

```diff
diff --git a/tests/migration-002-contact-details.test.ts b/tests/migration-002-contact-details.test.ts
index 9b8e60f..2248b59 100644
--- a/tests/migration-002-contact-details.test.ts
+++ b/tests/migration-002-contact-details.test.ts
@@ -135,7 +135,7 @@ describe('migración 2: caso normal', () => {
 
   it('genera la copia previa con la versión 1 y los mismos contactos', () => {
     seedVersionOne();
-    openOnDisk().close();
+    openOnDisk(MIGRATIONS.slice(0, 4)).close();
     expect(copies()).toHaveLength(1);
     const backup = inspect(join(folder, copies()[0] ?? ''));
     expect(version(backup)).toBe(1);
@@ -147,7 +147,7 @@ describe('migración 2: caso normal', () => {
 
   it('no crea historial ni seguimientos para los contactos existentes', () => {
     seedVersionOne();
-    const db = openOnDisk();
+    const db = openOnDisk(MIGRATIONS.slice(0, 4));
     expect(count(db, 'contact_stage_changes')).toBe(0);
     expect(count(db, 'follow_ups')).toBe(0);
   });
diff --git a/tests/migration-004-payments-voids-closing.test.ts b/tests/migration-004-payments-voids-closing.test.ts
index 2fa3ec7..7c594e9 100644
--- a/tests/migration-004-payments-voids-closing.test.ts
+++ b/tests/migration-004-payments-voids-closing.test.ts
@@ -149,7 +149,7 @@ describe('migración 4: caso normal', () => {
     expect(addPaymentsVoidsClosing.version).toBe(4);
     seedVersionThree();
     const before = snapshotVersionThree(inspect(path()));
-    const db = openOnDisk();
+    const db = openOnDisk(MIGRATIONS.slice(0, 4));
     expect(version(db)).toBe(4);
     expect(snapshotVersionThree(db)).toEqual(before);
     expect(db.prepare('SELECT paid_on, voided_on FROM charges').all()).toEqual([
diff --git a/tests/migration-005-trial-label.test.ts b/tests/migration-005-trial-label.test.ts
new file mode 100644
index 0000000..19cc00f
--- /dev/null
+++ b/tests/migration-005-trial-label.test.ts
@@ -0,0 +1,73 @@
+import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
+import { tmpdir } from 'node:os';
+import { join } from 'node:path';
+import Database from 'better-sqlite3-multiple-ciphers';
+import { afterEach, beforeEach, describe, expect, it } from 'vitest';
+import { MigrationError } from '../src/main/db/migrate';
+import { MIGRATIONS } from '../src/main/db/migrations';
+import { addTrialLabel } from '../src/main/db/migrations/005-trial-label';
+import { type AppDatabase, openDatabase } from '../src/main/db/open';
+
+const UP_TO_FOUR = MIGRATIONS.slice(0, 4);
+
+let folder: string;
+let opened: AppDatabase[];
+
+const path = () => join(folder, 'datos.db');
+const track = (db: AppDatabase) => {
+  opened.push(db);
+  return db;
+};
+const version = (db: Database.Database) => db.pragma('user_version', { simple: true });
+
+function seedVersionFour(names: readonly string[]): void {
+  const db = openDatabase(path(), UP_TO_FOUR);
+  const insert = db.prepare("INSERT INTO contacts (name, created_on) VALUES (?, '2026-12-01')");
+  for (const name of names) insert.run(name);
+  db.close();
+}
+
+beforeEach(() => {
+  folder = mkdtempSync(join(tmpdir(), 'coachapp-migracion-5-'));
+  opened = [];
+});
+
+afterEach(() => {
+  for (const db of opened) db.close();
+  rmSync(folder, { recursive: true, force: true });
+});
+
+describe('migración 5 de ensayo', () => {
+  it('es la quinta de la lista', () => {
+    expect(MIGRATIONS[4]).toBe(addTrialLabel);
+    expect(addTrialLabel.version).toBe(5);
+  });
+
+  it('falla al final con contactos existentes, deshace todo y deja la copia previa en versión 4', () => {
+    seedVersionFour(['Ana Ficticia', 'Beto Ficticio']);
+
+    expect(() => openDatabase(path())).toThrow(MigrationError);
+
+    const db = track(new Database(path(), { readonly: true }));
+    expect(version(db)).toBe(4);
+    expect(
+      db.prepare('SELECT name FROM pragma_table_info(?)').pluck().all('contacts'),
+    ).not.toContain('trial_label');
+    expect(db.prepare('SELECT COUNT(*) FROM contacts').pluck().get()).toBe(2);
+    const copies = readdirSync(folder).filter((file) => file.startsWith('datos.db.desde-v4-'));
+    expect(copies).toHaveLength(1);
+    const copy = track(new Database(join(folder, copies[0] ?? ''), { readonly: true }));
+    expect(version(copy)).toBe(4);
+    expect(copy.prepare('SELECT COUNT(*) FROM contacts').pluck().get()).toBe(2);
+  });
+
+  it('en una base nueva deja la columna vacía', () => {
+    const db = track(openDatabase(path()));
+
+    expect(version(db)).toBe(5);
+    expect(db.prepare('SELECT COUNT(*) FROM contacts').pluck().get()).toBe(0);
+    expect(db.prepare('SELECT name FROM pragma_table_info(?)').pluck().all('contacts')).toContain(
+      'trial_label',
+    );
+  });
+});
diff --git a/tests/restore-engine.test.ts b/tests/restore-engine.test.ts
index 2fd5dbd..373b7ed 100644
--- a/tests/restore-engine.test.ts
+++ b/tests/restore-engine.test.ts
@@ -213,8 +213,8 @@ describe('restaurar: caso normal', () => {
     );
     expect(result).toMatchObject({ ok: true });
 
-    const reopened = openData();
-    expect(reopened.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
+    const reopened = track(openDatabase(dataFile, MIGRATIONS.slice(0, 4)));
+    expect(reopened.pragma('user_version', { simple: true })).toBe(4);
     expect(reopened.prepare('SELECT name FROM contacts').pluck().all()).toEqual([
       'Persona de prueba',
     ]);
diff --git a/tests/restore-with-key.test.ts b/tests/restore-with-key.test.ts
index 2897685..81f4738 100644
--- a/tests/restore-with-key.test.ts
+++ b/tests/restore-with-key.test.ts
@@ -16,6 +16,7 @@ import { writeVerifiedCopy } from '../src/main/backup/verified-copy';
 import { type DatabaseKey, toRawKeyPragma } from '../src/main/db/database-key';
 import { openEncryptedReadOnly } from '../src/main/db/encrypted-export';
 import { isPlainSqliteFile } from '../src/main/db/file-header';
+import type { Migration } from '../src/main/db/migrate';
 import { MIGRATIONS } from '../src/main/db/migrations';
 import { type AppDatabase, openDatabase } from '../src/main/db/open';
 import { loadFictitiousData } from '../src/main/dev/fictitious-data';
@@ -117,9 +118,12 @@ async function makeInstallation(
   return { folder, key: material.key, keyFilePath };
 }
 
-function openInstallation(installation: Installation): AppDatabase {
+function openInstallation(
+  installation: Installation,
+  migrations: readonly Migration[] = MIGRATIONS,
+): AppDatabase {
   return track(
-    openDatabase(join(installation.folder, 'datos.db'), MIGRATIONS, {
+    openDatabase(join(installation.folder, 'datos.db'), migrations, {
       isDevelopment: false,
       key: installation.key,
       keyFilePath: installation.keyFilePath,
@@ -828,7 +832,7 @@ describe('restaurar una copia sin cifrar de una versión anterior', () => {
     expect(staged).toEqual(atVersion3);
     expect(encryptedSnapshotOf(dataFile)).toEqual(atVersion3);
 
-    const migrated = openInstallation(current);
+    const migrated = openInstallation(current, MIGRATIONS.slice(0, 4));
 
     expect(migrated.pragma('user_version', { simple: true })).toBe(4);
     expect(version3DataOf(migrated)).toMatchObject(expected);
diff --git a/tests/security-encrypt-existing.test.ts b/tests/security-encrypt-existing.test.ts
index 48f537c..6abf021 100644
--- a/tests/security-encrypt-existing.test.ts
+++ b/tests/security-encrypt-existing.test.ts
@@ -225,17 +225,20 @@ describe('protecting existing plain data', () => {
     const [first] = MIGRATIONS;
     if (first === undefined) throw new Error('No hay migraciones.');
     writePlainData(folder, { contacts: 4, plans: 0 }, [first]);
-    const session = newSession();
+    const upToFour = MIGRATIONS.slice(0, 4);
+    const session = newSession(folder, { migrations: upToFour });
     const { recoveryCode } = await session.startCreation();
     const unlocked = track(await session.completeCreation(secrets(PASSWORD, recoveryCode)));
-    expect(unlocked.db.pragma('user_version', { simple: true })).toBe(MIGRATIONS.at(-1)?.version);
+    expect(unlocked.db.pragma('user_version', { simple: true })).toBe(upToFour.at(-1)?.version);
     expect(contactNames(unlocked.db)).toEqual(expectedNames(4));
     unlocked.db.close();
     expect(isPlainSqliteFile(dataPath())).toBe(false);
     const premigrationCopies = () =>
       namesIn().filter((name) => name.startsWith('datos.db.desde-v'));
     expect(premigrationCopies()).toHaveLength(1);
-    track(await newSession().unlock({ password: PASSWORD })).db.close();
+    track(
+      await newSession(folder, { migrations: upToFour }).unlock({ password: PASSWORD }),
+    ).db.close();
     expect(premigrationCopies()).toHaveLength(1);
     expect(unencryptedCopiesIn()).toEqual([]);
   });
```

## Addendum: revisión adversarial por código (sin UI), 23 dic 2026

**Aclaración:** esto es lectura de código, sin ejecutar la app ni la UI. No reemplaza la prueba pendiente de "repetir el recorrido reordenando/cortando pasos en pantalla con instaladores reales", que sigue señalada como pendiente en este documento.

### 1. Copia previa a migrar (premigration-copy.ts / open.ts / migrate.ts) — **protegido**
`openDatabase` (`src/main/db/open.ts:38-45`) crea la copia (`createPremigrationCopy`) **antes** de llamar `runMigrations`, y solo si hay migraciones pendientes. Si el proceso muere justo después de escribir la copia pero antes de migrar: la base real no fue tocada todavía, y al reabrir se repite el mismo plan (se crea una copia nueva, con secuencia incrementada por `nextCopyName`, `premigration-copy.ts:23-33`) — no hay pérdida, solo una copia extra.
Dentro de una migración, `runMigrations` (`src/main/db/migrate.ts:77-96`) envuelve `migration.up(db)` y el `PRAGMA user_version` en una sola `db.transaction()`. Confirmado con la migración de ensayo (`coachapp-t50`, commit `1e23ed6`, `src/main/db/migrations/005-trial-label.ts:19-23`): hace `ALTER TABLE` + `UPDATE` y lanza error si llenó filas; en SQLite el DDL es transaccional, así que un corte a mitad (kill del proceso) deja el rollback journal/WAL para deshacer al reabrir; `user_version` no sube. Veredicto: protegido por transacción + numeración estricta (`assertNumbering`).

### 2. Copia verificada (verified-copy.ts) — **protegido**
`writeVerifiedCopy` (`src/main/backup/verified-copy.ts:86-110`) escribe siempre a `${targetPath}.parcial` vía `VACUUM INTO`, corre `assertCopyIsUsable` (integrity_check + user_version) y **recién después** hace `renameSync` al nombre final. Si el corte ocurre durante el `VACUUM INTO` o la verificación, el archivo nunca se renombra: queda como `.parcial` huérfano, nunca se expone como copia "verificada". Con clave (`protection`), el archivo de clave se copia y se verifica byte a byte (`copyKeyFileExactly`, líneas 60-67) **antes** del rename final de la base, así que en teoría podría quedar un `.clave` huérfano sin su `.bak` si el corte es justo ahí; no es grave porque `listFileNames`/`removeSurplusCopies` (`src/main/backup/folder.ts`) no tratan `.clave` sueltos como copias listables, y `writeVerifiedCopy` vuelve a chequear `if (existsSync(partialPath)) throw` al reintentar. Es acumulación de archivos `.parcial`/`.clave` huérfanos sin limpieza automática (no destructivo, solo clutter) — **no bloqueante**, vale una tarea de limpieza futura.

### 3. Migración de ensayo que "falla a la mitad" (rama `ensayo/t-50-migracion-5`) — **protegido**
La migración hace `ALTER TABLE contacts ADD COLUMN trial_label` y luego `UPDATE … SET trial_label = …`, y lanza `TrialMigrationFailure` si `filledContacts > 0`. Como corre dentro de `db.transaction()` (punto 1), el rollback deshace tanto el `UPDATE` como el `ALTER TABLE`: la base queda igual que antes, sin columna nueva ni versión subida. No se encontró manera de que quede a medias.

### 4. Cancelar una restauración a mitad (restore.ts / handlers.ts) — **protegido, con ventana mínima e inevitable**
El reemplazo real es un solo `renameSync(stagingPath, dataFilePath)` (`src/main/restore/restore.ts:297`), atómico a nivel de archivo en Windows. Antes de llegar ahí: se verifica la copia elegida, se hace copia de los datos actuales (protegido por punto 2), se arma el staging y se **inspecciona** antes de tocar nada — si falla, se limpia el staging y no se cierra ni reemplaza la base real (`restore.ts:277-291`). Solo después de esa validación se cierra la base y se reemplaza. La única ventana real es entre `db.close()` y el `renameSync`: si el proceso muere ahí, el archivo original sigue intacto (el rename nunca ocurrió) y queda un `.restaurando` huérfano, que se limpia en el próximo intento (`removeStagingFiles`) pero no en un simple reinicio sin reintentar restaurar — clutter, no pérdida de datos.

### 5. Repetir un paso — **protegido**
Restaurar la misma copia dos veces: cada llamada genera su propio nombre de pre-copia con secuencia (`nextPreRestoreSequence`) y reemplaza el archivo completo, operación idempotente. Abrir la app dos veces durante una migración: bloqueado por `app.requestSingleInstanceLock()` (`src/main/index.ts:381`); la segunda instancia solo enfoca la ventana existente y no abre un segundo handle de la base.

### Discrepancias / hallazgos menores (no bloqueantes)
- `.parcial`/`.clave` huérfanos tras un corte no se limpian automáticamente (puntos 1-2). Sugerencia: barrer huérfanos al iniciar, como ya se hace con `removeLeftoverCheckingFolder`.

**Pregunta para Gabriel:** ¿confirmás que la prueba de UI real (reordenar/cortar pasos en pantalla) sigue pendiente como bloqueante para cerrar T-50, dado que esta revisión de código no puede sustituirla?

