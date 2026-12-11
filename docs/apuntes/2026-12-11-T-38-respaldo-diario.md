# Apunte — T-38: el respaldo diario y la carpeta de copias

## 1. Qué se construyó

Cada día de uso, la app guarda una copia completa de los datos en una carpeta que elige el coach, la comprueba y solo entonces borra las copias que sobran.
Si no hay carpeta o la memoria USB no está, la app abre igual y lo avisa; si algo falla, las copias anteriores se conservan.
Todavía no hay pantalla para elegir la carpeta (T-39): están los canales que esa pantalla va a usar.

## 2. El flujo

1. Al abrir la app, antes de generar los cobros del día, se corre el respaldo (también cuando cambia el día con la app abierta).
2. Se lee `respaldo.json` para saber la carpeta. Sin carpeta o con la carpeta ausente, se anota el resultado y se sigue.
3. Si ya hay una copia de hoy, no se hace nada más.
4. Si no, `VACUUM INTO` escribe la copia con la extensión `.parcial`, se comprueba (`integrity_check` y versión de la base) y recién ahí se le pone su nombre final, sin pisar ningún archivo.
5. Con la copia nueva lista, se borran las diarias que sobran (quedan 10).
6. Para elegir carpeta, `backup:chooseFolder` abre el diálogo de Windows desde el proceso principal, valida la carpeta, la guarda y corre el respaldo de inmediato. `backup:getStatus` informa carpeta, último respaldo e intento; `backup:runNow` reintenta.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/main/backup/verified-copy.ts` | El único lugar que hace copias: escribe, comprueba y renombra |
| `src/main/backup/daily.ts` | El respaldo del día y su resultado; lo corre el arranque, el cambio de día y el botón |
| `src/main/backup/folder.ts` | Lista solo archivos y borra las copias que sobran |
| `src/main/backup/settings.ts` | Lee y guarda la carpeta en `respaldo.json`; reconoce rutas de red |
| `src/main/backup/handlers.ts` | Los tres canales y las validaciones de la carpeta elegida |
| `src/main/db/premigration-copy.ts`, `src/main/db/open.ts` | La copia previa a actualizar usa lo mismo y se poda solo después de migrar bien |
| `src/main/index.ts`, `src/preload/index.ts`, `src/shared/ipc.ts`, `src/shared/backup.ts` | Conexión de los canales y tipos |
| `tests/backup-*.test.ts` | Pruebas con carpetas temporales y fechas inyectadas |

## 4. Conceptos nuevos

- **Escribir a un temporal y renombrar:** la copia se arma como `.parcial`; si el programa se corta a la mitad, queda un `.parcial` que nunca se confunde con una copia buena. Renombrar es casi instantáneo, así que un archivo con nombre final siempre está completo.
- **Comprobar antes de borrar:** las copias viejas solo se borran cuando la nueva ya pasó la comprobación. Si no, un fallo dejaría al coach sin ninguna.
- **El proceso principal elige la ruta:** la interfaz no puede mandar una ruta; solo pide «elegir carpeta» y el diálogo se abre del lado del proceso principal. Así un error o un ataque en la interfaz no logra escribir donde quiera.
- **Resultados en vez de excepciones:** `runDailyBackup` devuelve `created`, `already-today`, `no-folder`, `folder-missing` o `backup-failed`. Quien llama decide qué hacer y una falla nunca impide abrir la app.
- **Resolver la ruta real antes de comparar:** una misma carpeta puede escribirse de varias formas (nombre corto `RUNNER~1`, un alias o unión, mayúsculas, `..`). Para saber si una carpeta está dentro de la de datos se resuelve cada lado con `realpath` del ancestro que exista y se vuelve a agregar lo que falta. Compararlas como texto falló en el servidor de pruebas por el nombre corto.
- **Comparar segmentos, no prefijos de texto:** `..foo` empieza con `..` pero es una carpeta normal; lo que significa «fuera» es que el primer segmento sea exactamente `..`.
- **Mayúsculas en Windows:** `Copia.db` y `copia.db` son el mismo archivo. Por eso se comprueba que el destino no exista antes de renombrar: si no, se pisaría un archivo ajeno.

## 5. Por qué se hizo así

- La carpeta se guarda en `respaldo.json`, fuera de la base: no hace falta una migración, y restaurar una copia vieja no cambia la carpeta elegida.
- Las copias previas a actualizar se podan **solo después de migrar bien**, y se conserva la más reciente de cada una de las últimas 3 versiones de la base. Un hallazgo del verificador mostró que con una migración que fallaba, cuatro aperturas seguidas borraban la copia que permite volver al instalador anterior.
- La numeración de las copias del mismo día usa «el número más alto + 1», no el primer nombre libre; si no, un número mayor podía ser una copia más vieja.
- Al leer `respaldo.json` se aplica la misma regla que al elegir: si alguien lo edita a mano y pone una ruta de red o la carpeta de datos, se ignora como «sin carpeta» y el archivo no se toca. La regla vive en un solo lugar (`settings.ts`) y la usan la pantalla, el arranque, el cambio de día, `runNow` y `getStatus`.
- El «último respaldo» solo cuenta copias diarias con fecha de hoy o anterior: una copia con fecha futura no debe esconder que los respaldos recientes están fallando.
- Las carpetas de red se rechazan: las operaciones son síncronas y una ruta de red caída podría congelar la app. OneDrive, Google Drive de escritorio y una USB funcionan porque tienen ruta local.
- Con datos ficticios no se respalda: esa base se recrea en cada arranque.

## 6. Qué podría romperse

- Mientras una actualización siga fallando, las copias previas se acumulan sin tope.
- Un `.parcial` de otro día (por un corte de luz) queda hasta que se borre a mano.
- Una copia de hoy de 0 bytes cuenta como hecha, porque se decide por el nombre.
- Si la generación de cobros falla de forma continua, el vigilante repite el respaldo cada minuto.
- Elegir la carpeta que contiene a la de datos se acepta; el borrado solo toca nombres de copia reconocidos, así que no hay pérdida de datos.
- Un archivo `COACHAPP-RESPALDO-<hoy>.DB` en mayúsculas no se reconoce como copia de hoy.
- Una unidad de red mapeada se rechazó en una prueba real; OneDrive, Google Drive y una USB real no se probaron: las hace Gabriel.
- Con bases de cientos de MB, la copia congela la ventana un momento (unos 260 MB tardaron 1,4 s en disco local).

## 7. Autoevaluación

1. ¿Por qué la copia se escribe como `.parcial` y se renombra al final?
2. ¿Por qué la interfaz no manda la ruta de la carpeta?
3. Una actualización con dos migraciones falla en la segunda y el coach abre la app cuatro veces. ¿Qué pasa con la copia de antes de actualizar y por qué?
4. ¿Por qué `..foo` dentro de la carpeta de datos se rechaza aunque empiece con `..`?

**Respuestas**

1. Para que un archivo con nombre de copia sea siempre una copia completa; un corte a la mitad solo deja un `.parcial`.
2. Para que un error o un ataque en la interfaz no pueda hacer que la app escriba en una carpeta cualquiera; el diálogo y las validaciones están en el proceso principal.
3. Se conserva: las copias previas solo se podan después de migrar bien, y aun entonces se guarda la más reciente de cada versión, así que la de la versión original sigue ahí para volver al instalador anterior.
4. Porque solo es «fuera» cuando el primer segmento de la ruta relativa es exactamente `..`; `..foo` es el nombre de una carpeta común dentro de datos.
