# Apunte — T-46: copias y restauración con la base cifrada

PR #97 (copias, T-46a), #100 y #101 (restaurar, T-46b) y #102 (pantalla, T-46c).

## 1. Qué se construyó

Cada copia de respaldo queda cifrada y lleva al lado su archivo de clave.
Se puede restaurar una copia vieja o de otra computadora con la contraseña o el código de su día.
La contraseña de hoy no cambia al restaurar.

## 2. El flujo

**Respaldar:** se escribe la copia, se comprueba abriéndola con la clave, se copia `datos.db.clave` como `<copia>.clave` y recién al final la copia recibe su nombre definitivo. Si la copia existe, su archivo de clave también.

**Restaurar**

1. La lista muestra la protección de cada copia: sin cifrar, de esta instalación, necesita la contraseña de su día o le falta su archivo de clave.
2. Si es de otra clave, se escribe la contraseña o el código de ese día (`restore:unlockCopy`).
3. Se guarda una copia de los datos actuales, con su archivo de clave.
4. La copia elegida se prepara cifrada con la clave de hoy y se comprueba.
5. Se reemplaza `datos.db` y la app se reinicia. `datos.db.clave` no cambia.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/main/backup/verified-copy.ts`, `daily.ts`, `folder.ts` | Copia con clave, su `.clave`, y poda de las dos juntas |
| `src/main/db/premigration-copy.ts`, `open.ts` | La copia previa a migrar también cifrada |
| `src/main/restore/inspect.ts`, `unlock-copy.ts` | Comprobar una copia cifrada y abrirla con su secreto |
| `src/main/restore/restore.ts`, `handlers.ts` | Restaurar recifrando con la clave actual |
| `src/main/restore/encrypt-plain-copy.ts` | Cifrar una copia vieja que estaba sin cifrar |
| `src/renderer/src/backup/RestorePanel.tsx`, `restore-view.ts` | La pantalla (T-46c) |

## 4. Conceptos nuevos

- **Recifrar:** abrir datos con una clave y volver a escribirlos con otra (`PRAGMA rekey`).
- **Archivo de trabajo:** una copia temporal en `comprobando/` para revisar una copia cifrada sin tocar la original. Se borra al terminar y al arrancar.
- **Token:** la pantalla no ve rutas de archivos; recibe un identificador que solo el proceso principal sabe traducir.
- **Campo no controlado:** la contraseña se lee del campo al enviar y no se guarda en el estado de React.

## 5. Por qué se hizo así

- **El `.clave` viaja con cada copia:** sin él, la copia no se abre en otra computadora.
- **Restaurar no adopta la clave de la copia:** la persona sigue entrando con su contraseña de hoy.
- **Las copias sin cifrar se cifran copiando fila por fila** (`encrypt-plain-copy.ts`) en vez de `exportToEncryptedFile`: así la copia original se lee desde memoria y no se le escribe nada. Gabriel lo aceptó.
- **El límite de intentos se comparte** con el arranque: no se puede probar contraseñas desde restaurar para saltarse la espera.

## 6. Qué podría romperse

- **Migraciones futuras:** el copiador propio puede fallar con tablas cuyo nombre empiece con `sqlite` más otro carácter, columnas generadas o búsqueda de texto (FTS5); en tablas sin `INTEGER PRIMARY KEY` renumera las filas. Revisarlo en cada migración.
- **Restaurar una copia sin cifrar grande bloquea la ventana:** 3,7 s con 40 MB y 11,7 s con 133 MB.
- **Copias anteriores sin cifrar:** siguen así hasta que la poda las reemplace.
- No se probó con una USB real.

## T-46c: la pantalla

- Cada copia cifrada de otra clave pide «Contraseña o código de recuperación del {fecha}».
- Si la copia no se puede leer al abrirla, se avisa, se recarga la lista y el foco queda en el aviso.
- La lista se recarga una sola vez: si se vuelve a conectar la USB, hay que salir y entrar a «Respaldo».

## 7. Autoevaluación

1. ¿Por qué la copia recibe su nombre definitivo después de escribir su `.clave`?
2. Si se restaura una copia hecha con una contraseña vieja, ¿con cuál se entra después?
3. ¿Por qué la pantalla manda un token y no una ruta?

**Respuestas**

1. Para que nunca exista una copia sin su archivo de clave.
2. Con la contraseña de hoy: los datos se recifran con la clave actual.
3. Para que la interfaz no pueda pedir que se abra cualquier archivo del disco.
