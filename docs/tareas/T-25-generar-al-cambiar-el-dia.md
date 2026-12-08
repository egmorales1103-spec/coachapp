# Ficha de tarea — T-25: generar al cambiar el día con la app abierta y avisar qué se omitió

Estado: **aprobada (8 dic 2026): decisiones como se recomendaron** · CRM: CD-T-25 en `docs/plan_crm.json` · Entrega 2 · Tamaño S (al límite; ver decisión 5) · Verificador independiente: **sí** · Revisión humana: **sí** (cobros) · Aprobación previa: no

## Objetivo

Que un coach que deja la app abierta varios días (o duerme la computadora y la despierta otro día) tenga los mismos cobros que si la hubiera cerrado y abierto: **cuando cambia la fecha local, se vuelve a correr la generación de T-24**. Y que el coach **vea** lo que T-24 solo anota: las membresías omitidas por datos incompletos (D26), el aviso de reloj retrocedido (D20) y la falla de la generación.

## Depende de

- T-24 integrada (función de generación y su informe). D20 y D26 aprobadas.
- Antes de programar, Gabriel aprueba las decisiones de abajo.
- Toca `src/shared/ipc.ts` y `src/preload/index.ts`, igual que T-26 y T-27: si van a la vez, se integra una primero y la otra se pone al día (contrato del plan).

## Punto de entrada

- La función e informe de T-24 en `src/main/charge-generation/`.
- `src/main/index.ts`: arrancar el vigilante del día después de la generación inicial; `powerMonitor` de Electron para `resume` y `unlock-screen`.
- `src/shared/ipc.ts` y `src/preload/index.ts`: el canal de lectura y el evento (decisión 2).
- Interfaz: el componente `Notice` existente (`src/renderer/src/components/Notice.tsx`), montado arriba en `App.tsx`; el texto se arma en una función pura `src/renderer/src/charge-generation/generation-notice-view.ts`, como los otros `*-view.ts`.
- Pruebas: `tests/day-watcher.test.ts` (con temporizadores falsos de Vitest y «hoy» inyectado) y `tests/generation-notice-view.test.ts`.

## Alcance

Entra:
- Un **vigilante del día** (`createDayWatcher`) en el proceso principal: cada 60 s compara `localToday()` con la fecha de la última generación **exitosa**; si cambió, corre la generación de T-24. También revisa al volver de suspensión o al desbloquear la sesión (decisión 1).
- Si la generación falla, no se marca el día como hecho: se reintenta en el próximo chequeo.
- Canal de solo lectura `charges:getGenerationReport` y evento `charges:generationReport` del proceso principal hacia la interfaz, cada vez que hay un informe nuevo (decisión 2).
- El informe que llega a la interfaz incluye, para cada omitida, el nombre del contacto, el nombre del plan y el motivo en español; nada de eso se escribe en logs.
- Aviso en la parte superior de la app cuando el último informe tiene: reloj retrocedido (con la fecha de la última apertura), falla de la generación o membresías omitidas. El coach lo puede cerrar; vuelve a aparecer con el próximo informe que tenga problemas (decisión 3).

No entra:
- Refrescar las listas abiertas (estado «vencido», cobros nuevos en el detalle) al cambiar el día: se ven al volver a cargar la pantalla. La pantalla de cobros (T-28) decide si escucha el evento.
- Corregir una membresía incompleta (no hay pantalla para eso todavía; T-30 edita el día).
- Una salida al reloj que estuvo adelantado (decisión 5 de T-24).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen.

Caso normal
- App abierta a las 23:59 y pasa la medianoche: en menos de un minuto se generan los cobros del día nuevo, igual que si se hubiera reabierto.
- Computadora suspendida tres días y despertada: al reanudar se generan los cobros de esos días (incluido un cambio de mes) sin esperar al chequeo.
- Varios chequeos el mismo día no corren la generación de nuevo; y si corriera, no crearía duplicados (T-24).
- Sin problemas en el informe, no se muestra ningún aviso.
- Una membresía omitida aparece en el aviso como «Ana (Plan mensual): fecha de inicio no válida» o similar, con todas las omitidas listadas.

Dato inválido o faltante
- Reloj retrocedido con la app abierta (se cambia la fecha de Windows hacia atrás): no se genera nada y el aviso dice que la fecha es anterior a la última apertura, mostrando esa fecha.
- La interfaz arranca después de la generación inicial: al montar, lee el informe por el canal y muestra el aviso si corresponde (no se pierde por llegar tarde al evento).
- El canal de lectura no recibe datos de la interfaz; el evento solo va del proceso principal a la interfaz.

Servicio externo caído
- Archivo bloqueado cuando cambia el día: el aviso dice que no se pudieron generar los cobros; al minuto siguiente, ya sin bloqueo, se generan y el aviso desaparece.
- Disco lleno: lo mismo, sin cobros a medias.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas del vigilante con temporizadores falsos y relojes inyectados: medianoche, suspensión de varios días, reloj hacia atrás, falla y reintento.
- Pruebas de la función que arma el texto del aviso: sin problemas, una omitida, varias, reloj, falla.
- Verificador independiente: recibe solo la ficha. Intenta que la generación corra dos veces el mismo día, que una falla quede sin reintento, y que el aviso no aparezca cuando la interfaz carga tarde.
- Prueba manual: con la app abierta, cambiar la fecha de Windows al día siguiente y luego hacia atrás; ver el aviso y los cobros.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas sin contar pruebas, rama `feat/generar-al-cambiar-el-dia`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte con los conceptos nuevos (temporizadores en el proceso principal, `powerMonitor`, eventos del proceso principal a la interfaz y cómo se limpian, temporizadores falsos en pruebas).

## Decisiones de diseño (aprobadas por Gabriel el 8 dic 2026, tal como se recomendaron)

1. **Cómo se detecta el cambio de día.** Recomendado: **chequeo cada 60 s más `powerMonitor` (`resume`, `unlock-screen`)**. Es simple y no depende de calcular cuánto falta para la medianoche (que falla con la suspensión o si el usuario cambia la hora). Alternativa: un `setTimeout` hasta la medianoche; menos chequeos, pero hay que rearmarlo en cada caso raro.
2. **Cómo se entera la interfaz.** Recomendado: **evento del proceso principal** (`webContents.send`) expuesto en el preload como `onGenerationReport(callback)`, que devuelve una función para dejar de escuchar, **más** el canal de lectura para el arranque. Es un patrón nuevo en el repo (hoy todos los canales son pedido-respuesta), pero chico y explícito. Alternativa: que la interfaz pregunte por el canal cada 60 s; sin patrón nuevo, pero con dos relojes que pueden desfasarse.
3. **Cuándo se cierra el aviso.** Recomendado: **el coach lo cierra**, y reaparece con el próximo informe que tenga problemas (una omitida sigue omitida cada día hasta que se corrija). Alternativa: que no se pueda cerrar mientras haya omitidas; molesta todo el día por algo que hoy no se puede corregir desde la app.
4. **Datos personales en el informe.** El informe que viaja a la interfaz lleva nombre y plan para que el aviso se entienda; vive en memoria y **nunca** se escribe en logs ni en mensajes de error técnicos. Recomendado: así. Alternativa: solo ids, pero el coach no sabría de quién se trata.
5. **Tamaño.** Tiene proceso principal, preload e interfaz. Recomendado: un solo PR; si pasa de 400 líneas sin pruebas, se divide en T-25a (vigilante, canal y evento) y T-25b (aviso).
6. **Reloj atrasado no se reintenta cada minuto** (desvío aprobado el 8 dic 2026). Solo un resultado `failed` deja el día sin resolver; con `clock-behind` se espera a que cambie la fecha, porque reintentar con la misma fecha da siempre el mismo resultado.
7. **Aviso cerrado** (hallazgo del verificador, aprobado el 8 dic 2026). Un aviso cerrado vuelve a aparecer solo si cambia el problema (resultado, código u omitidas), no cada vez que se repite la misma falla.
8. **Tamaño** (aprobado el 8 dic 2026). El ajuste del aviso cerrado llevó el código a unas 429 líneas sin pruebas; se acepta en un solo PR, sin dividir en T-25a y T-25b.

## Riesgos

- Temporizadores que quedan vivos al cerrar la app: el vigilante se detiene en `will-quit`, antes de cerrar la base.
- Generación al mismo tiempo que un pago o una conversión: better-sqlite3 es sincrónico y todo corre en el mismo proceso, así que no se mezclan; la transacción `immediate` de T-24 lo asegura igual.
- Evento escuchado varias veces (por recargas de la interfaz en desarrollo): el preload devuelve la función para dejar de escuchar y `App.tsx` la llama al desmontar.
