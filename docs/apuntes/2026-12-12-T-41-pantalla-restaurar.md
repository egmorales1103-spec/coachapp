# Apunte — T-41: el panel «Restaurar una copia»

## 1. Qué se construyó

Un panel dentro de la sección «Respaldo» donde el coach ve sus copias en una tabla, elige una, lee en palabras qué va a pasar y confirma.
Usa solo los tres canales de T-40; no toca el proceso principal. La interfaz nunca ve rutas ni nombres de archivo, solo el código (token) de cada copia.
Con el conjunto ficticio no hay panel: la sección dice que no se restaura.

## 2. El flujo

1. Al abrir el panel se llama a `listRestoreCopies` y se muestra una tabla con fecha («hace N días»), tipo, versión, contactos y cobros.
2. «Buscar otra copia…» abre el diálogo del proceso principal (`chooseRestoreFile`) y agrega la elegida a la lista. Si se cancela, aparece un mensaje neutro, no un error.
3. Una copia con problema (versión más nueva, ilegible, demasiado grande) sale desactivada, con su motivo.
4. Al elegir una copia aparece la confirmación: qué se pierde, que antes se guarda una copia de los datos de hoy y que la app se reinicia. Si la copia es de una versión anterior, avisa que se actualizará al abrir.
5. «Restaurar y reiniciar» manda solo `{ id }`. Mientras tanto un bloqueo cubre la pantalla («Restaurando…») y el resto de la interfaz queda inerte.
6. Si salió bien, el proceso principal reinicia la app y la pantalla desaparece con ella. Si el canal rechaza la restauración, se vuelve a la lista con su mensaje.
7. Si la llamada no responde o se rechaza sin motivo, a los 8 segundos se desbloquea con un mensaje propio.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/renderer/src/backup/RestorePanel.tsx` | El panel: lista, búsqueda, confirmación y bloqueo mientras restaura |
| `src/renderer/src/backup/RestorePanel.module.css` | Estilos del panel y del bloqueo |
| `src/renderer/src/backup/restore-view.ts` | Funciones puras: textos, fechas, qué copias se pueden elegir, mensajes de error |
| `src/renderer/src/backup/BackupScreen.tsx` | Agrega el panel (o el aviso de datos ficticios) a la sección |
| `src/renderer/src/backup/BackupScreen.module.css` | Un estilo para la nota |
| `tests/restore-view.test.ts` | Pruebas de las funciones puras |

## 4. Conceptos nuevos

- **`ref` contra `state`:** `isRestoringRef` y `isSearchingRef` guardan «ya hay un pedido en marcha» sin esperar a que React vuelva a dibujar. Con solo `state`, un doble clic rápido podía mandar dos pedidos antes de que el botón se desactivara.
- **Contador de épocas (`listEpoch`):** cada carga de la lista toma un número; solo la última puede escribir el resultado. Así una respuesta lenta y vieja no pisa a una nueva.
- **`inert` y `alertdialog`:** `#root` se marca inerte y el bloqueo es un diálogo modal que atrapa el Tab. El teclado no puede llegar a un botón debajo.
- **Funciones puras:** todo texto y toda decisión están en `restore-view.ts`, sin React, para probarlas sin dibujar nada.

## 5. Por qué se hizo así

- **Un token y no una ruta:** quien manda una ruta decide qué archivo se restaura (ver el apunte de T-40).
- **Temporizador de 8 s solo para fallos:** tras un éxito, `restartApp()` hace `app.relaunch()` y `app.exit(0)`, y el proceso termina; no hay pantalla que desbloquear. Solo una llamada rechazada o sin respuesta necesita salida.
- **El bloqueo es un portal en `document.body`:** así queda fuera de `#root`, que es lo que se vuelve inerte.

## 6. Qué podría romperse

- El aviso de «versión anterior» usa la versión más alta de la lista como referencia. Si la lista solo tiene copias previas a actualizar, no sale; la migración y su copia previa se hacen igual.
- Si el reinicio real tarda más de 8 segundos y justo la llamada se rechazó, el mensaje de «no respondió» puede aparecer con la app todavía cerrándose.
- No se probó con una USB real.
- El componente solo se probó a mano con el build; las pruebas automáticas cubren las funciones puras.
- Pasó de las 400 líneas del PR (unas 680 de código con CSS); Gabriel lo aceptó.

## 7. Autoevaluación

1. ¿Por qué hace falta `isRestoringRef` si el botón ya se desactiva con `disabled={isBusy}`?
2. ¿Qué problema evita el contador `listEpoch`?
3. ¿Por qué el temporizador de 8 segundos no se arma después de una restauración exitosa?

**Respuestas**

1. Porque `disabled` cambia cuando React vuelve a dibujar; entre dos clics muy seguidos el estado todavía no cambió. El `ref` cambia al instante y el segundo clic se descarta.
2. Que una respuesta lenta de una carga anterior reemplace a una más nueva y deje la tabla con datos viejos.
3. Porque tras un éxito el proceso principal reinicia y termina la app con `app.exit(0)`; no queda pantalla que desbloquear. El temporizador es para cuando la llamada falla o no responde.
