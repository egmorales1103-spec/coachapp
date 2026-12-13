# Apunte — T-39: la pantalla «Respaldo» y su aviso

## 1. Qué se construyó

Una sección nueva, «Respaldo», donde el coach elige la carpeta de las copias, ve cuándo fue la última y puede pedir una copia ahora.
Además, un aviso arriba de todas las secciones que avisa si no hay carpeta o si el último respaldo falló.
No hay función nueva en el proceso principal: la pantalla usa los tres canales que dejó T-38.

## 2. El flujo

1. Al abrir la app, `App` crea un solo estado del respaldo con el hook `useBackupStatus` y le pide a `backup:getStatus` carpeta, último respaldo y último intento.
2. `BackupNotice` (el aviso) y `BackupScreen` (la pantalla) leen ese mismo estado; las funciones puras de `backup-view.ts` deciden qué texto y qué aviso corresponden.
3. Sin carpeta: aparece un recordatorio que se puede cerrar hasta la próxima apertura, con «Elegir carpeta».
4. Con la carpeta ausente (USB fuera) o con un respaldo fallido: aparece un error **sin** botón de cerrar, con «Reintentar», mientras el problema siga.
5. «Elegir carpeta» y «Respaldar ahora» llaman a `chooseBackupFolder` y `runBackupNow`; mientras responden, los botones quedan deshabilitados y dicen «Guardando…».
6. Con datos ficticios la sección solo explica que ahí no se respalda y no hay aviso.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/renderer/src/backup/backup-view.ts` | Funciones puras: textos de la pantalla, qué aviso mostrar y si se puede cerrar |
| `src/renderer/src/backup/useBackupStatus.ts` | Hook que carga el estado, corre las acciones y descarta respuestas viejas |
| `src/renderer/src/backup/BackupScreen.tsx` | La sección «Respaldo» |
| `src/renderer/src/backup/BackupNotice.tsx` | El aviso global |
| `src/renderer/src/App.tsx`, `src/renderer/src/assets/icons/lucide-icons.tsx` | La sección nueva (última de la barra) y el ícono `hard-drive` |
| `tests/backup-view.test.ts` | Pruebas de las reglas de textos y avisos |

## 4. Conceptos nuevos

- **Estado compartido con un hook:** si la pantalla y el aviso pidieran el estado cada uno por su lado, podrían mostrar cosas distintas. Un solo hook en `App` es la única fuente y los dos componentes lo leen.
- **Respuestas fuera de orden:** una lectura lenta puede terminar después de una acción más nueva y pisarla. Un contador (`epoch`) se incrementa en cada acción y las lecturas con un número viejo se descartan.
- **Bloquear el doble clic con un `ref`:** el estado de React tarda un ciclo en actualizarse; un `ref` cambia al instante y evita lanzar dos respaldos con dos clics seguidos.
- **Reglas en funciones puras:** qué aviso toca y si se puede cerrar son funciones sin React, así se prueban con datos simples sin abrir ninguna ventana.
- **`role="alert"` y `role="status"`:** el primero hace que el lector de pantalla lo anuncie de inmediato (errores); el segundo lo anuncia sin interrumpir (advertencias).

## 5. Por qué se hizo así

- Los avisos de error no se pueden cerrar: un respaldo que falla no debe poder ocultarse con un clic. El recordatorio de «sin carpeta» sí, porque es una invitación y no un fallo.
- «Reintentar» llama a `runBackupNow`: es la misma acción que haría el coach a mano.
- Si una recarga en segundo plano falla, el aviso conserva el último estado conocido en lugar de desaparecer; justo cuando algo anda mal no puede perderse la protección.
- Cada mensaje se muestra una sola vez: el aviso global y la pantalla no repiten el texto de la acción ni el del canal.
- Con la carpeta ausente la tarjeta dice «No se puede leer la carpeta», no «Todavía no hay copias»: puede haber copias en la USB que no está.
- Al entrar a la sección se recarga en silencio, sin «Cargando…», para que el aviso global no parpadee.
- No se tocó `src/main` ni `src/shared`: la pantalla no inventa nada que el proceso principal no ofrezca.

## 6. Qué podría romperse

- El diff pasó de las 400 líneas de la ficha (489 sin pruebas); se aceptó porque es una sola pantalla.
- Si el reloj estuvo adelantado, las copias viejas se acumulan sin aviso (límite conocido de T-37; no tiene tarea).
- La prueba con una USB real y con OneDrive o Google Drive la hace Gabriel; se simuló renombrando la carpeta.
- No se probó disco lleno real: se usó una carpeta sin permiso de escritura como equivalente.

## 7. Autoevaluación

1. ¿Por qué el aviso de «carpeta ausente» no tiene botón de cerrar y el de «sin carpeta» sí?
2. ¿Qué problema resuelve el contador `epoch` del hook?
3. ¿Por qué se usa un `ref` además del estado para evitar el doble clic?

**Respuestas**

1. Un respaldo que falla es un riesgo para los datos y no debe poder ocultarse; «sin carpeta» es una invitación a configurar algo y puede esperar.
2. Una lectura que empezó antes de una acción puede terminar después y mostrar un resultado viejo; el contador la descarta.
3. El estado de React se actualiza en el siguiente ciclo; un segundo clic rápido podría entrar antes. El `ref` cambia al instante.
