# Apunte — T-40: restaurar una copia (motor, canales y reinicio)

## 1. Qué se construyó

El código que, dada una copia de seguridad, comprueba que sirve, guarda antes los datos actuales y reemplaza el archivo de la base por la copia; después la app se reinicia sola con esos datos.
La interfaz nunca ve rutas: pide una lista de copias, elige una por un código que no dice nada (un «token») y manda solo ese código.
Todavía no hay pantalla: esa es T-41. Esta tarea fue en dos PR: el motor (PR 1) y los canales con el reinicio (PR 2).

## 2. El flujo

1. `restore:listCopies` junta las copias diarias de la carpeta de respaldo y las previas de la carpeta de datos, las comprueba una por una y devuelve fecha, versión, cantidad de contactos y cobros y un posible problema. Cada una lleva un token nuevo.
2. Si la copia no está en esas carpetas, `restore:chooseFile` abre el diálogo de Windows **desde el proceso principal** y devuelve una candidata «externa», también con token y sin ruta.
3. `restore:run` recibe solo `{ id }`. Si el token no existe, venció (30 minutos) o es de una lista anterior, responde `restore-id-invalid`.
4. `restoreFromCopy` hace, en este orden, y se detiene sin tocar nada si falla algo antes de cerrar la base:
   - rechaza si son datos ficticios, si la conexión ya está restaurando o si la ruta de datos no es la de la conexión;
   - comprueba que la copia no sea el propio `datos.db`;
   - `inspectCopy`: la copia sirve (`integrity_check`, versión de 1 hasta la de la app, tablas esperadas);
   - comprueba espacio libre: 3 veces el mayor entre la base y la copia;
   - guarda los datos actuales como `datos.db.antes-de-restaurar-AAAA-MM-DD[-n].bak`;
   - copia la elegida a `datos.db.restaurando` y la vuelve a comprobar;
   - cierra la base, borra `-wal` y `-shm` (si el `-wal` tiene datos, aborta) y renombra `.restaurando` sobre `datos.db`;
   - poda las copias «antes de restaurar» a las 3 más recientes, sin tocar la nueva.
5. Si salió bien: se detiene el vigilante del día y `app.relaunch()` más `app.exit(0)` reabren la app; al abrir, `openDatabase` migra si la copia era de una versión anterior.
6. Si falló con la base ya cerrada: un cuadro de Windows con el mensaje y reinicio con los datos de antes. Si falló con la base abierta: el error vuelve a la interfaz y no se reinicia.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/main/restore/restore.ts` | `restoreFromCopy`: los pasos del flujo y los mensajes de error en español |
| `src/main/restore/inspect.ts` | `inspectCopy` y `listRestoreCandidates`: comprueban las copias sin modificarlas |
| `src/main/restore/handlers.ts` | Los tres canales, los tokens y el reinicio |
| `src/main/backup/rules.ts` | `nextPreRestoreSequence`: numera con «el más alto del día + 1» |
| `src/main/index.ts`, `src/preload/index.ts`, `src/shared/ipc.ts` | Conexión de los canales; `will-quit` cierra la base solo si sigue abierta |
| `src/shared/restore.ts` | Tipos de candidatas, códigos de error y resultado |
| `tests/restore-*.test.ts` | Pruebas con carpetas temporales y fallas inyectadas |

## 4. Conceptos nuevos

- **Reemplazo atómico:** renombrar un archivo sobre otro es una sola operación del sistema: queda el viejo o el nuevo, nunca uno a medias. Todo se prepara en `.restaurando` y lo único que cambia la base real es el renombre final.
- **Copia de seguridad antes de restaurar:** si el coach elige la copia equivocada, la copia «antes de restaurar» es la vuelta atrás.
- **Los archivos `-wal` y `-shm`:** en modo WAL, SQLite anota los cambios recientes en un registro aparte. Si se reemplaza `datos.db` y queda un registro viejo, podría aplicarse a la base nueva y mezclarla; por eso se borran antes, y si todavía tiene datos no se sigue.
- **Token opaco:** un código al azar (UUID) que el proceso principal guarda en un mapa en memoria junto a la ruta real. La interfaz solo conoce el código, así que un error o ataque en la interfaz no puede pedir restaurar «C:\...\cualquier archivo». Vence a los 30 minutos y cada lista nueva invalida los de la anterior.
- **Leer la copia a memoria:** para comprobar una copia sin crear archivos auxiliares junto a ella (una copia cruda de un `datos.db` en modo WAL crearía `-shm` y `-wal` al abrirla), `inspectCopy` lee sus bytes y los abre en memoria. Una imagen con cabecera WAL no abre en memoria, así que solo en esa imagen se cambia la marca de modo (bytes 18 y 19). La copia que se restaura conserva sus bytes originales.
- **Tope de 200 MB:** leer a memoria usa unas 2 veces el tamaño del archivo; por encima del tope la copia se marca «demasiado grande para comprobarla desde la app» y no se lee.
- **`db.name`:** la conexión sabe de qué archivo viene; se usa para no aceptar una ruta de datos que no sea la suya.
- **Un `WeakSet` como candado:** marca la conexión que está restaurando, para que una segunda llamada reciba `restore-in-progress`.
- **Errores con código y mensaje fijo:** ningún mensaje lleva una ruta o un nombre de archivo, porque pueden contener el nombre del coach.
- **La respuesta que no llega:** después de un éxito, `app.exit(0)` mata el proceso antes de que la respuesta llegue a la interfaz. T-41 no debe tratar ese rechazo como un error.

## 5. Por qué se hizo así

- Los auxiliares del WAL se borran **antes** del renombre, no después: si el borrado fallara después, un registro viejo quedaría junto a la base nueva.
- El espacio exigido es 3 veces el mayor de los dos tamaños: hacen falta la copia previa, el archivo de preparación y margen.
- La copia se comprueba dos veces, al elegirla y ya copiada, porque entre una y otra el archivo pudo cambiar.
- La lectura en memoria con tope reemplazó a la apertura normal tras un hallazgo del verificador (copias crudas en WAL dejaban archivos junto a ellas); `immutable=1` se probó y better-sqlite3 lo rechaza. El verificador comprobó que la imagen en memoria nunca acepta una copia que la lectura en disco rechace (300 corrupciones al azar).
- Reiniciar con `app.relaunch()` evita volver a conectar todos los canales con una base nueva: se arranca de cero y listo.
- Un token desconocido y una entrada mal formada dan el mismo código, `restore-id-invalid`, para no revelar qué tokens existen.
- Restaurar desde la copia más antigua la deja entre las que se podan después; los datos anteriores quedan en la copia nueva, así que no se pierde nada.
- Se reutiliza `writeVerifiedCopy` y `removeSurplusCopies` (T-37 y T-38): una sola forma de hacer y podar copias.

## 6. Qué podría romperse

- Falla real del renombre en Windows (por ejemplo, un antivirus): solo se probó simulada. El resultado sería el cuadro de error y el reinicio con los datos de antes.
- Disco lleno real, rutas de red y USB reales: no se probaron.
- La poda a 3 copias previas no se vio en la app real: sin empaquetar está desactivada por diseño (T-37), y solo la cubren las pruebas.
- Con una copia de unos 200 MB el pico de memoria ronda 450 MB.
- Elegir el propio `datos.db` con el diálogo aparece como restaurable y falla recién al restaurar con `restore-copy-invalid`.
- Entre el cierre de la base y el reinicio, los otros canales devuelven errores genéricos unos segundos; no se pierde nada.
- Una prueba manual con Playwright tocó por error la base de desarrollo (`coachapp-dev`) porque Electron en Windows no respeta la variable `APPDATA`; se limpió con aprobación y los lanzadores de prueba ahora redirigen la carpeta con `app.setPath`.

## 7. Autoevaluación

1. ¿Por qué la interfaz manda un token y no la ruta de la copia?
2. ¿Por qué se guarda una copia de los datos actuales antes de reemplazarlos y qué garantiza que un fallo no deje la base a medias?
3. ¿Por qué se leen las copias a memoria para comprobarlas y por qué hay un tope de tamaño?

**Respuestas**

1. Porque quien manda la ruta decide qué archivo se restaura; con un token, el proceso principal solo acepta copias que él mismo listó o que el coach eligió en su diálogo, y un fallo en la interfaz no puede apuntar a otro archivo.
2. La copia previa es la vuelta atrás si el coach se equivoca. La atomicidad viene de preparar todo en `.restaurando` y hacer un único renombre: queda el archivo viejo o el nuevo, nunca uno a medias.
3. Abrir una copia cruda en WAL crearía archivos auxiliares junto a ella; en memoria no se toca nada. Leerla entera usa unas 2 veces su tamaño, así que por encima de 200 MB se rechaza como no comprobable.
