# Apuntes — T-25: generar al cambiar el día con la app abierta y avisar qué se omitió

Fecha: 2026-12-08 · PR #60 (integrado el 8 dic 2026) · ficha en [docs/tareas/T-25-generar-al-cambiar-el-dia.md](../tareas/T-25-generar-al-cambiar-el-dia.md)

Aquí solo va lo nuevo. La generación, `last_seen_on` y el informe, en [T-24](2026-12-08-T-24-generar-cobros-al-abrir.md). Cómo viaja un canal pedido-respuesta, en [T-08](2026-12-01-t08-canales-contactos.md). Las funciones puras `*-view.ts` que arman lo que muestra una pantalla, en [T-15](2026-12-03-T-15-pipeline.md).

## 1. Qué se construyó

- Si el coach deja la app abierta de un día para otro, o suspende la computadora y la despierta otro día, los cobros nuevos aparecen solos, igual que si la hubiera cerrado y abierto.
- Arriba de la app aparece un aviso cuando algo no se pudo generar: membresías con datos incompletos (con el nombre de la persona y el plan), reloj atrasado (con la fecha de la última apertura) o una falla de la base.
- El coach puede cerrar el aviso; vuelve solo si cambia el problema.

## 2. El flujo: la app queda abierta la noche del 7 de enero

Ana tiene una membresía desde el 15 de septiembre; el cobro de enero se genera desde el 8.

1. Al abrir la app el 7, `src/main/index.ts` corre la generación de T-24 (`generateChargesAndKeepReport`), crea la ventana y arranca el vigilante con `startDayWatcher`, pasándole el informe inicial.
2. `createDayWatcher` anota el **día resuelto**: el 7, porque el informe salió bien. Arma un `setInterval` de 60 s y engancha `check` a `powerMonitor` (`resume` y `unlock-screen`).
3. Cada 60 s, `check` pregunta: ¿la fecha local sigue siendo el día resuelto? Hasta la medianoche, sí, y no hace nada.
4. A las 00:00:10 del 8, la fecha ya no coincide. `check` corre la generación: se crea el cobro de enero y `last_seen_on` pasa al 8.
5. El nuevo día resuelto es el 8. Si la generación hubiera fallado, quedaría sin resolver y se reintentaría en el próximo chequeo.
6. `check` llama a `onReport`, que arma el resumen (con nombres, solo en memoria) y lo manda a la interfaz con `webContents.send` por el evento `charges:generationReport`, si la ventana no se cerró.
7. En la interfaz, `GenerationNotice` recibe el resumen por `onGenerationReport`. Sin problemas, no muestra nada.
8. Si la ventana se hubiera cargado después del arranque (y se perdió el primer evento), `GenerationNotice` igual pide el último informe por el canal `charges:getGenerationReport` al montarse.
9. Al cerrar la app, `will-quit` detiene el vigilante y **después** cierra la base.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/main/charge-generation/day-watcher.ts` | El vigilante: temporizador, día resuelto, `check` y `stop` |
| `src/main/charge-generation/summary.ts` | Agrega nombre de contacto y plan a las omitidas; handler del canal de lectura |
| `src/main/charge-generation/repository.ts` | Consulta de los nombres de las membresías omitidas |
| `src/main/charge-generation/generate.ts` | Renombre a `generateChargesAndKeepReport`; mensaje «en un minuto» |
| `src/main/index.ts` | Arranca y detiene el vigilante, `powerMonitor`, el canal y el evento |
| `src/shared/ipc.ts`, `src/shared/charge-generation.ts` | Canal, evento (`IPC_EVENTS`) y tipos del resumen |
| `src/preload/index.ts` | `getGenerationReport` y `onGenerationReport`, que devuelve cómo dejar de escuchar |
| `src/renderer/src/charge-generation/generation-notice-view.ts` | Funciones puras: texto del aviso, firma y estado de «cerrado» |
| `src/renderer/src/charge-generation/GenerationNotice.tsx` | El aviso; se suscribe, lee el inicial y limpia al desmontar |
| `src/renderer/src/components/Notice.tsx`, `App.tsx` | `Notice` acepta una lista; `App` monta el aviso |
| `tests/day-watcher.test.ts`, `tests/charge-generation-summary.test.ts`, `tests/generation-notice-view.test.ts` | Vigilante con temporizadores falsos, resumen y aviso |

## 4. Conceptos nuevos

**Un temporizador en el proceso principal, y cómo apagarlo.** `setInterval(check, 60_000)` corre `check` cada minuto mientras el proceso viva. Hay que apagarlo con `clearInterval` antes de cerrar la base: si un chequeo corriera con la base cerrada, fallaría. Por eso `will-quit` llama a `dayWatcher.stop()` y recién después a `db.close()`. `stop` también marca `isStopped`, así un `resume` que llegue tarde no hace nada.

**Comparar en vez de calcular.** La forma «obvia» sería calcular cuánto falta para la medianoche y poner un `setTimeout`. Falla con la suspensión (el temporizador se congela mientras la computadora duerme) y si el usuario cambia la hora. El vigilante no calcula nada: cada minuto **compara** la fecha de hoy con el último día resuelto. Si la computadora estuvo dormida tres días, al despertar la fecha es distinta y genera; si el usuario cambió la hora, también. Lo único que se paga es un chequeo barato por minuto. `powerMonitor` adelanta ese chequeo al despertar o desbloquear.

**Eventos del proceso principal a la interfaz.** Hasta ahora todo era pedido-respuesta: la interfaz pregunta (`invoke`) y el proceso principal contesta (`handle`). Aquí es al revés: el proceso principal **avisa** sin que le pregunten (`webContents.send`), y la interfaz escucha (`ipcRenderer.on`). Con `contextIsolation`, la interfaz no ve `ipcRenderer`: el preload expone `onGenerationReport(callback)` y devuelve una función que quita el oyente. `GenerationNotice` la llama al desmontarse; si no, cada recarga de la interfaz en desarrollo sumaría un oyente más.

**Evento más lectura inicial, sin pisarse.** Un evento solo lo recibe quien ya está escuchando. Si la ventana carga después de la generación inicial, se perdería el aviso. Por eso el componente hace dos cosas: se suscribe al evento **y** lee el último informe por el canal. Si llega un evento antes que la respuesta de la lectura, la lectura (que es más vieja) se descarta con `hasReceivedEvent`. Así nunca se muestra un informe viejo encima de uno nuevo.

**Una «firma» para decidir si algo cambió.** El coach cierra un aviso; un minuto después llega otro informe con la misma falla. ¿Se vuelve a mostrar? Para decidirlo se arma una firma del aviso: el resultado, el código del problema y, para las omitidas, cada membresía con los códigos de sus motivos (`generationNoticeSignature`). Si la firma nueva es igual a la del aviso cerrado, sigue cerrado; si cambia, se muestra. Los nombres no entran en la firma: renombrar a un contacto no debería reabrir el aviso.

**Temporizadores falsos en las pruebas.** Esperar 60 s reales por prueba sería lento. Vitest reemplaza `setInterval` por uno controlado (`vi.useFakeTimers`) y la prueba avanza el tiempo a mano (`vi.advanceTimersByTime(60_000)`). Con «hoy» inyectado, se prueba la medianoche, tres días de suspensión o el reloj hacia atrás en milisegundos. La prueba manual con Playwright confirmó lo mismo en la app real: arrancada a las 23:59:10, el cobro de enero apareció a los 60 s.

## 5. Por qué se hizo así y no de otra forma

- **Chequeo cada 60 s más `powerMonitor` (decisión 1).** Ver «comparar en vez de calcular».
- **Evento más canal de lectura (decisión 2).** Que la interfaz preguntara cada minuto daría dos relojes desfasados.
- **El coach cierra el aviso (decisión 3), y vuelve solo si cambia el problema (decisión 7).** Sin la firma, una falla que persiste lo reabría cada minuto.
- **Nombres en el aviso, nunca en logs (decisión 4).** El coach necesita saber de quién se trata; los logs no.
- **El reloj atrasado no se reintenta cada minuto (decisión 6).** El resultado depende solo de «hoy» y de `last_seen_on`; reintentar con la misma fecha da siempre lo mismo. Solo `failed` se reintenta.
- **Un solo PR de ~429 líneas (decisión 8).** El exceso vino del ajuste del aviso.

## 6. Qué podría romperse

- **Cerrar la base antes de detener el vigilante:** un chequeo en ese instante fallaría.
- **Olvidar quitar el oyente** en un componente nuevo que escuche el evento: se acumulan oyentes y el aviso se procesa varias veces.
- **Una excepción dentro de `onReport`** sale sin capturar del temporizador (hallazgo D2 del verificador, riesgo bajo). Se resuelve con el registro de errores de T-47.
- **Algo que cambie `last_seen_on` con la app abierta** (por ejemplo, restaurar un respaldo en la Entrega 3): el vigilante no lo notaría hasta el próximo cambio de fecha. Hoy no existe.
- **Corregir una membresía omitida (T-30):** hoy un día con omitidas cuenta como resuelto, así que sus cobros se generarían recién al día siguiente. T-30 tiene que decidirlo.
- **Cambiar la fecha de Windows no dispara `powerMonitor`:** la demora es de hasta 60 s.

## 7. Tres preguntas de autoevaluación

1. La computadora se suspende el viernes a las 18:00 con la app abierta y se despierta el lunes a las 8:00. ¿Cuándo se generan los cobros del fin de semana, y por qué no hace falta esperar al chequeo?
2. El archivo de datos queda bloqueado por otro programa durante 5 minutos justo al pasar la medianoche. El coach cierra el aviso de falla. ¿Qué ve en esos 5 minutos y qué pasa al liberarse el archivo?
3. ¿Por qué `GenerationNotice` lee el informe por el canal si igual escucha el evento?

### Respuestas

1. Al despertar: `powerMonitor` emite `resume`, `check` ve que la fecha (lunes) no es el día resuelto (viernes) y genera en ese momento todo lo que tocó en esos días. El chequeo de 60 s también lo haría, pero `resume` lo adelanta.
2. El aviso cerrado no vuelve: cada minuto la generación falla con el mismo problema, la firma es la misma y sigue cerrado. Al liberarse el archivo, el próximo chequeo genera bien; el informe sin problemas no muestra aviso y borra el «cerrado», así que si el problema volviera más tarde, el aviso aparecería otra vez.
3. Porque un evento solo llega a quien ya escucha. La generación inicial corre antes de crear la ventana, así que su evento se pierde si la interfaz todavía no cargó. La lectura por el canal trae ese informe; si mientras tanto llega un evento nuevo, la lectura se descarta para no pisarlo.
