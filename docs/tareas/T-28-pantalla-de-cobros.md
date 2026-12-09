# Ficha de tarea — T-28: pantalla de cobros

Estado: **aprobada (9 dic 2026), con todas las decisiones recomendadas** · CRM: CD-T-28 en `docs/plan_crm.json` · Entrega 2 · Tamaño M, en dos PR (decisión 1) · Verificador independiente: **sí en T-28a** (canal nuevo que muestra montos, como T-20b), no en T-28b · Revisión humana: **sí** (dinero) · Aprobación previa: no

## Objetivo

Una sección «Cobros» donde el coach ve **todos** los cobros de todos sus clientes, filtrados por estado, y desde ahí **registra pagos y anula** con los canales ya verificados de T-26 y T-27. Es la pantalla del flujo «Registrar un pago» de la ficha de arranque: elige el cobro, anota la fecha, queda pagado.

## Depende de

- T-24, T-25, T-26 y T-27 integradas.
- Decisiones aprobadas por Gabriel el 9 dic 2026.
- Le siguen T-33 (botón de recordatorio en esta pantalla) y T-35 (dashboard, que tiene que sumar lo mismo; contrato del plan).
- Puede ir **en paralelo con T-29**: T-28 trabaja en `src/main/charges/` y en la interfaz; T-29 en `src/main/memberships/`. Las dos agregan canales en `ipc.ts`, `index.ts` y `preload`; la segunda en integrarse conserva las líneas de las dos.

## Punto de entrada

- Canal de lectura nuevo en el módulo `src/main/charges/` (`handlers.ts`, `repository.ts`), con `chargeStateOf` y `chargeStatus`, que ya existen.
- Canales que la pantalla usa sin cambiarlos: `charges:pay`, `charges:voidPayment`, `charges:void`, `charges:undoVoid`, y el evento `charges:generationReport` de T-25.
- Interfaz: sección nueva `src/renderer/src/charges/` (`ChargesScreen.tsx`, `charges-view.ts` con las funciones puras), entrada nueva en el menú de `App.tsx`. Componentes base de `docs/diseno.md` (`Table`, `Tag`, `Button`, `TextField`, `Notice`, `EmptyState`) y `Amount` / `money-format.ts` para los montos. Estados con ícono y texto, no solo color (`chargeStatusView` de `memberships-view.ts`; reutilizarlo, no copiarlo).
- Pruebas: `tests/charges-list.test.ts` (canal) y `tests/charges-view.test.ts` (funciones puras de la pantalla).

## Alcance

**T-28a — canal de lectura `charges:list`** (verificador: sí)
- Recibe `{ filter }`, con `filter` en `por-cobrar` (pendientes y vencidos), `vencido`, `pagado`, `anulado` o `todos` (decisión 2).
- Devuelve `{ today, charges, count, totalCents, currency }`. Cada cobro trae lo de `ContactCharge` más `contact_id`, `contact_name`, `plan_name` y `membership_closed_on`.
- El estado se calcula en el proceso principal con `chargeStatus` y «hoy» local; «vencido» no se guarda (regla del CLAUDE.md).
- Orden (decisión 3): por cobrar y vencidos, por fecha límite ascendente (lo más viejo primero); pagados, por fecha de pago descendente; anulados, por fecha de anulación descendente; todos, por fecha límite descendente.
- `totalCents` es la suma de los cobros devueltos, en enteros, calculada en el proceso principal con la misma función que tendrá que usar T-35 (decisión 4).
- Solo lectura; no recibe nada más que el filtro.

**T-28b — pantalla** (verificador: no)
- Entrada «Cobros» en el menú, con filtro por estado (por defecto «Por cobrar»), cantidad y total del filtro, y tabla: contacto, plan, mes, fecha límite, monto, estado y acciones.
- Acciones según el estado, con la tabla de la ficha de T-27 (decisión 5):
  - pendiente o vencido: **Registrar pago** y **Anular cobro**;
  - pagado: **Anular pago** (muestra la fecha de pago);
  - anulado: **Deshacer anulación**.
- **Registrar pago**: formulario corto con la fecha (por defecto hoy, en fecha local; no se puede elegir una futura) y confirmar.
- **Anular** y **deshacer**: formulario con el motivo obligatorio (hasta 200 caracteres, con contador) y confirmar. El texto del botón dice qué pasa («Anular el pago», «Anular el cobro», «Deshacer la anulación»).
- Muestra los errores de los canales con su mensaje, incluidos `reason-invalid`, `reason-too-long`, `paid-on-future`, `charge-already-paid` y `charge-voided`.
- Después de cada acción, la lista se vuelve a pedir (no se edita a mano en la pantalla).
- Escucha el evento `charges:generationReport` y vuelve a pedir la lista cuando llega uno nuevo (cambio de día o generación), y deja de escuchar al desmontar.
- Estado vacío por filtro («No hay cobros por cobrar»), estado de carga y error de carga con reintentar; nunca un total a medias.
- Desde el nombre del contacto se puede ir a su detalle.

No entra:
- Botón de recordatorio por WhatsApp (T-33).
- Pagar o anular desde el detalle del contacto (decisión 6).
- Buscar por nombre, filtrar por mes o exportar.
- Ver el historial de eventos de un cobro (decisión 7).
- Cerrar membresías ni editar el día (T-29, T-30, T-31).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Ningún nombre, monto ni motivo en logs o errores técnicos.

Caso normal
- Con el conjunto ficticio, «Por cobrar» muestra los pendientes y vencidos de todos los clientes, el más viejo primero, con la cantidad y el total correctos (calculados a mano en la prueba).
- Registrar un pago con la fecha de hoy: el cobro sale de «Por cobrar» y aparece en «Pagados»; la cantidad y el total se actualizan.
- Anular el pago: vuelve a «Por cobrar» como pendiente o vencido según su fecha límite.
- Anular un cobro: pasa a «Anulados»; deshacer la anulación lo devuelve.
- Un cobro de una membresía cerrada aparece igual (su deuda se mantiene, D9) y se distingue con una marca «membresía cerrada».
- Con la app abierta, al cambiar el día (T-25) la lista se actualiza sola: un pendiente cuya fecha límite pasó aparece como vencido.
- Estados con ícono y texto, montos con el formato de `docs/diseno.md`.

Dato inválido o faltante
- `charges:list` con un filtro desconocido, faltante o de otro tipo: error claro, sin consultar.
- Registrar pago sin fecha o con una futura: la pantalla no deja confirmar, y si igual llega al canal, muestra su mensaje.
- Anular sin motivo, con solo espacios o con más de 200 caracteres: no deja confirmar; `reason-invalid` se muestra con su mensaje.
- Doble clic en confirmar: el botón queda desactivado mientras se guarda; si igual llegan dos, la segunda muestra el error del canal y la lista queda bien.
- Sin cobros en el filtro: estado vacío, no un error.

Servicio externo caído
- Archivo bloqueado o disco lleno al pagar o anular: mensaje del canal, el cobro sigue como estaba y la lista no cambia.
- Falla al cargar la lista: mensaje claro y reintentar; no se muestra un total parcial ni la lista anterior como si fuera actual.

## Verificación

- `npm run verificar` con la salida real en cada PR.
- T-28a: pruebas del canal con una base que tenga cobros en los cuatro estados, de varios clientes y una membresía cerrada; totales calculados a mano. Verificador independiente con solo la ficha: intenta que la lista y el detalle del contacto muestren estados distintos para el mismo cobro, que el total no coincida con la suma de las filas, y colar filtros raros.
- T-28b: pruebas de las funciones puras de la pantalla (acciones por estado, textos, total con formato, estado vacío). Prueba manual con Playwright: pagar, anular el pago, anular el cobro, deshacer, errores, y el cambio de día con la app abierta.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia; archivos tocados y comandos con su salida real.
- Ramas `feat/canal-lista-cobros` (T-28a) y `feat/pantalla-cobros` (T-28b), cada PR de menos de 400 líneas sin contar pruebas.
- Antes de cada merge, Gabriel explica el cambio. Apunte al cerrar T-28b.

## Decisiones de diseño (aprobadas el 9 dic 2026, las recomendadas)

1. **Dos PR.** Recomendado: **T-28a canal con verificador y T-28b pantalla**, como T-20. El canal muestra montos de todos los clientes y merece su propia verificación; la pantalla sola ya ronda las 400 líneas.
2. **Filtros.** Recomendado: **«Por cobrar» (pendientes y vencidos) por defecto**, más «Vencidos», «Pagados», «Anulados» y «Todos». Es lo que el coach mira a diario. Alternativa: una pestaña por cada uno de los cuatro estados, sin «Por cobrar»; obliga a mirar dos listas para saber qué falta cobrar.
3. **Orden.** Recomendado: lo más urgente primero (fecha límite más vieja) en «Por cobrar» y «Vencidos»; lo más reciente primero en «Pagados» y «Anulados».
4. **Total en la lista.** Recomendado: **cantidad y total del filtro**, sumados en el proceso principal en céntimos; T-35 usa la misma función para que lista y dashboard no difieran (contrato del plan). Alternativa: solo la cantidad y dejar los montos al dashboard; el coach no sabría cuánto le deben sin ir a otra pantalla.
5. **Cómo se piden la fecha y el motivo.** Recomendado: **un formulario corto en la misma fila o en un panel**, con el componente de campo existente; **nunca** `confirm()` ni `prompt()` del navegador. Alternativa: una ventana modal nueva; es un componente más que diseñar y hacer accesible.
6. **Pagar desde el detalle del contacto.** Recomendado: **fuera de T-28**; el detalle sigue de solo lectura y T-31 (pantalla de la membresía) decide si suma acciones. Así esta tarea no toca `MembershipsSection`.
7. **Historial de eventos.** Recomendado: **fuera de T-28**; el estado y la fecha de pago o anulación alcanzan para el día a día. Si hace falta ver «por qué se anuló», es una tarea aparte con un canal `charges:history`.
8. **Actualizarse al cambiar el día.** Recomendado: **sí**, escuchando el evento de T-25, que ya existe. Sin esto, un pendiente seguiría como pendiente hasta salir y volver a la sección.

## Riesgos

- Que la lista y el detalle del contacto calculen distinto el estado: los dos usan `chargeStatus` en el proceso principal con el mismo «hoy».
- Que el total use decimales: se suma en céntimos enteros y se formatea solo al mostrar.
- Que la fecha por defecto del pago sea la de UTC: se arma con la fecha local, como `localToday`.
- Muchos cobros (años de historial en «Todos»): una sola consulta con `JOIN`; si se vuelve lento, se agrega paginación en otra tarea.
