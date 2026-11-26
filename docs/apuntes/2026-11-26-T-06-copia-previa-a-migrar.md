# Apuntes — T-06: copia previa con `VACUUM INTO` antes de migrar

Fecha: 2026-11-26 · rama `feat/copia-previa-a-migrar` · Entrega 0 del plan · ficha en [docs/tareas/T-06-copia-previa-a-migrar.md](../tareas/T-06-copia-previa-a-migrar.md)

## Orden de lectura (unos 40 minutos)

1. La ficha, secciones «Alcance» y «Criterios» (5 min): qué se prometió.
2. `src/main/db/open.ts` (5 min): dónde se decide copiar. Son pocas líneas.
3. `src/main/db/premigration-copy.ts` (15 min): la copia en sí. Leelo de abajo hacia arriba: primero `createPremigrationCopy`, después las funciones pequeñas que usa.
4. `src/main/db/migrate.ts`, solo `planMigrations` (5 min): la parte nueva que «mira sin tocar».
5. `src/main/db/startup-error.ts` (2 min): el mensaje para el coach.
6. `tests/db-premigration-copy.test.ts` (10 min): una prueba por criterio de la ficha. Leé solo los nombres de los `it(...)` primero.

## 1. Qué se construyó

- Antes de actualizar la estructura de una base que ya tenía datos, la app guarda una copia completa del archivo, junto al original.
- Comprueba que la copia sirve (no está dañada y es de la misma versión) antes de tocar nada.
- Si la copia falla, no se migra y los datos quedan como estaban. Si la migración falla después, la copia queda ahí para volver atrás.

## 2. El flujo, paso a paso

1. `openDatabase()` (en `open.ts`) abre el archivo y activa `foreign_keys`.
2. Llama a `planMigrations()`, que solo **mira**: revisa la numeración, lee la versión del archivo y dice cuáles migraciones faltan. No modifica nada.
3. Si la base ya tenía datos (versión 1 o más) **y** falta alguna migración, llama a `createPremigrationCopy()`. Si es un archivo nuevo (versión 0) o ya está al día, no copia.
4. La copia se escribe con `VACUUM INTO` en un nombre temporal que termina en `.parcial`.
5. Se abre ese temporal en modo solo lectura y se comprueba: `integrity_check` da `ok` y la versión es la de origen.
6. Solo si pasó la comprobación se renombra a `datos.db.desde-v1-2026-11-26.bak`. Un `.bak` siempre es una copia completa.
7. Recién ahí corre `runMigrations()`, como en T-05.
8. Si la migración falla, se deshace (T-05) y el mensaje agrega que hay una copia de seguridad en la misma carpeta.
9. Si cualquier paso de la copia falla, se borra el `.parcial`, se lanza un error en español sin la ruta y no se migra.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/main/db/premigration-copy.ts` (nuevo) | Elige un nombre libre, hace `VACUUM INTO`, comprueba la copia y la renombra. Define `PremigrationCopyError`. |
| `src/main/db/open.ts` | Decide si hace falta copiar y llama a la copia justo antes de migrar. |
| `src/main/db/migrate.ts` | Nueva función `planMigrations()`, que separa «mirar qué falta» de «aplicar». `runMigrations()` la usa por dentro. |
| `src/main/db/startup-error.ts` | Muestra tal cual el mensaje de la copia fallida, antes de tratar el error como un problema de archivo de SQLite. |
| `tests/db-premigration-copy.test.ts` (nuevo) | Casos normal, dato inválido y disco o archivo con problemas, con bases en carpetas temporales. |

## 4. Conceptos nuevos

- **`VACUUM INTO 'archivo'`:** un comando de SQLite que escribe una copia compacta y consistente de la base en otro archivo. Lo pedimos nosotros porque el ADR 0002 prohíbe `db.backup()`: no funciona con la base cifrada que llega más adelante.
- **Copia consistente:** una copia donde todo coincide en un mismo instante. Copiar el archivo a mano mientras la base está abierta puede dar una copia a medias.
- **`PRAGMA integrity_check`:** SQLite recorre el archivo y confirma que su estructura no está dañada. Responde `ok` si todo está bien.
- **Archivo temporal con renombrado:** se escribe en un nombre provisional (`.parcial`) y solo al terminar se renombra al definitivo. Así, si se corta la luz a mitad de la copia, no queda un `.bak` roto que parezca bueno.
- **WAL:** un modo de SQLite donde las escrituras recientes viven en un archivo aparte hasta que se integran. `VACUUM INTO` las incluye; una copia de archivo a mano no.
- **Modo solo lectura (`readonly`):** abre el archivo sin poder cambiarlo. Se usa para comprobar la copia sin alterarla.

## 5. Por qué se hizo así

- **Copiar solo si hay migraciones pendientes y la base tiene datos:** una base nueva no tiene nada que proteger, y una al día no cambia. Así no se acumulan copias inútiles en cada arranque.
- **`planMigrations()` separada:** `migrate.ts` sigue sin tocar el disco. La decisión «¿copio?» necesita saber qué falta, y para eso había que poder preguntarlo sin aplicar nada. Además rechaza antes de copiar una versión futura, negativa o una lista mal numerada.
- **Nombre con versión y fecha, y nunca pisar:** `desde-v1-2026-11-26.bak`. Si ya existe uno igual (por ejemplo, una migración falló y se reintentó), se usa `-2`, `-3`. Una copia anterior puede ser la única que tiene datos buenos.
- **`.parcial` más renombrado:** la regla «un `.bak` es siempre una copia completa» deja de depender de que nada falle a mitad de camino.
- **No borrar nada:** borrar copias viejas es T-37 (política de D30) y CLAUDE.md pide aprobación para borrar.
- **Mensajes sin ruta:** la ruta lleva el nombre de usuario de Windows, que es un dato personal.
- **Parámetro en vez de texto armado:** `VACUUM INTO ?` recibe la ruta como parámetro. No se concatena SQL, aunque la ruta tenga apóstrofos o espacios.

## 6. Decisiones no obvias y alternativas descartadas

| Decisión | Alternativa descartada | Por qué |
|---|---|---|
| Misma carpeta que `datos.db` | Subcarpeta `copias/` | Menos piezas por ahora. Si D30 pide subcarpeta, se mueve en T-37. |
| Si la copia falla, se frena todo | Migrar igual y avisar | Sin red de seguridad, una migración fallida podría perder datos. |
| La comprobación abre la copia aparte | Fiarse de que `VACUUM INTO` no lanzó error | Un disco con problemas puede escribir un archivo vacío sin error. |
| Hasta 100 nombres por día | Sin límite | Un bucle infinito en un arranque sería peor que un aviso. |

## 7. Qué podría romperse

- **Copias que se acumulan:** cada migración real deja una copia nueva y nada las borra hasta T-37. Es poco, pero crece.
- **Disco casi lleno:** la copia pesa lo mismo que la base. Si no cabe, el arranque se frena con un aviso claro, pero el coach no puede abrir la app hasta liberar espacio.
- **Fechas:** el nombre usa la fecha local de Windows. Si el reloj está mal, el nombre también (solo afecta el nombre).
- **La base cifrada (T-42):** la copia previa tendrá que acompañarse de su archivo de clave. Eso es T-46.
- **Mensaje incompleto en un caso (hallado por el verificador, severidad menor):** si la copia se hace bien pero la migración falla porque el archivo es de solo lectura, está bloqueado o el disco se llenó, el cuadro de error dice «No se pudo escribir en el archivo de datos…» y no menciona que ya hay una copia. El texto no es falso y los datos no corren riesgo, pero el coach no se entera de la copia. Queda como mejora pendiente: `startup-error.ts` da prioridad a los códigos de archivo de SQLite sobre la frase que agrega `open.ts`.
- **Copia vacía hecha a mano:** si alguien deja un `.bak` de 0 bytes con el nombre del día, no se detecta ni se pisa: se usa el nombre siguiente (`-2`). La comprobación de integridad solo se aplica a la copia que se acaba de crear.
- **Biome y los worktrees:** `npm run lint` falla si hay worktrees anidados en `.claude/worktrees`, porque Biome encuentra más de un `biome.json` raíz. No es un fallo del código. Los worktrees se quitan al integrar sus ramas.

## 8. Rompelo vos (predicciones: comprobalas)

1. En `premigration-copy.ts`, comentá la línea `assertCopyIsUsable(partialPath, fromVersion);`. Debería fallar la prueba «con una copia vacía no migra».
2. En `open.ts`, cambiá `current >= 1` por `current >= 0`. Debería fallar «una base nueva (versión 0) no genera copia».
3. En `pickFreeCopyPath`, quitá `!existsSync(candidate) &&`. Debería fallar «si el nombre de la copia ya existe, no lo pisa».

Volvé a dejar el código como estaba después de cada experimento.

## 9. Preguntas de autoevaluación

1. ¿Por qué la copia se escribe primero como `.parcial` y no directamente como `.bak`?
2. ¿Por qué `open.ts` llama a `planMigrations()` antes de copiar, en vez de copiar siempre?
3. Si una migración falla después de la copia, ¿en qué versión queda la base y qué contiene la copia?

### Respuestas

1. Para que un `.bak` sea siempre una copia completa y comprobada. Si el proceso se corta a mitad de la escritura, queda un `.parcial`, que nunca se usa como respaldo.
2. Para no copiar cuando no hace falta (base nueva o al día) y para rechazar antes de tocar el disco una versión futura, negativa o una lista mal numerada.
3. La base queda en la versión de origen, porque T-05 deshace la migración entera. La copia tiene exactamente los datos y la versión de antes de intentarlo.
