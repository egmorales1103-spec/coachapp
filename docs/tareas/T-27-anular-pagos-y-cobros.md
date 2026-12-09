# Ficha de tarea — T-27: anular pagos y cobros con motivo, sin borrar nada

Estado: **aprobada (8 dic 2026): decisiones como se recomendaron** · CRM: CD-T-27 en `docs/plan_crm.json` · Entrega 2 · Tamaño M · Verificador independiente: **sí** · Revisión humana: **sí** (dinero y regla de negocio) · Aprobación previa: no

## Objetivo

Que lo equivocado se corrija **anulando con motivo, nunca borrando** (D11), con las reglas de D27:
- **Anular un pago** devuelve el cobro a pendiente o vencido.
- **Anular un cobro** solo si no está pagado (primero se anula su pago). Un anulado sigue ocupando su periodo y no se vuelve a generar.
- **Deshacer la anulación** de un cobro, también con motivo.

Cada operación cambia la columna de estado y agrega su evento en `charge_events` en la misma transacción (decisión 2 de T-23). Reglas y canales, sin pantalla (T-28).

## Depende de

- T-26 integrada (módulo `src/main/charges/` y canal de pago). T-23 integrada. D11 y D27 aprobadas.
- Antes de programar, Gabriel aprueba las decisiones de abajo.
- Le siguen T-28 (pantalla), T-29 (cerrar membresía, que anula los cobros posteriores que el coach elija), T-34 y T-48.
- Toca `src/shared/ipc.ts` y `src/preload/index.ts`, igual que T-25: si van a la vez, se integra una primero.

## Punto de entrada

- `VOID_REASON_MAX_LENGTH` en `src/shared/rules/billing.ts`; regla nueva `validateVoidReason` en el mismo archivo o en `src/shared/rules/void-reason.ts`.
- Limpieza de espacios e invisibles en los bordes: la de `src/shared/rules/contact.ts` (`BORDER_BLANKS`); si se reutiliza, se exporta desde ahí en vez de copiarla.
- Módulo `src/main/charges/` de T-26: agregar los tres handlers y las funciones del repositorio.
- Canales nuevos en `src/shared/ipc.ts`, `src/main/index.ts` y `src/preload/index.ts`.
- Pruebas: `tests/void-reason-rules.test.ts` y `tests/charges-void.test.ts`.

## Máquina de estados

| Estado actual | Pagar (T-26) | Anular pago | Anular cobro | Deshacer anulación |
|---|---|---|---|---|
| Pendiente o vencido | → pagado | `charge-not-paid` | → anulado | `charge-not-voided` |
| Pagado | `charge-already-paid` | → pendiente o vencido | `charge-paid` («anulá primero el pago») | `charge-not-voided` |
| Anulado | `charge-voided` | `charge-not-paid` | `charge-already-voided` | → pendiente o vencido |

## Alcance

Entra:
- `charges:voidPayment` `{ chargeId, reason }`: `paid_on` vuelve a vacío; evento `payment_voided` con motivo.
- `charges:void` `{ chargeId, reason }`: `voided_on` = hoy; evento `charge_voided` con motivo.
- `charges:undoVoid` `{ chargeId, reason }`: `voided_on` vuelve a vacío; evento `charge_void_undone` con motivo.
- En los tres: `occurred_on` y `created_on` = hoy (decisión 2); transacción `immediate`; lectura del cobro dentro de la transacción; `UPDATE` con la guarda del estado esperado y comprobación de que cambió una fila.
- Motivo (decisión 1): obligatorio; se limpian espacios e invisibles de los bordes y se guarda limpio; no puede quedar vacío; sin carácter nulo; como máximo 200 caracteres **contados en caracteres Unicode** (`[...motivo].length`), nunca con `.length` (decisión 12 de T-23).
- Funciones del repositorio que no abren su propia transacción, para que T-29 las use dentro de la suya al cerrar una membresía (decisión 3).
- Cada canal devuelve el cobro actualizado con su estado.
- Errores: `charge-id-invalid`, `charge-not-found`, `reason-required`, `reason-too-long`, `reason-invalid` (motivo que no es texto, con un carácter nulo en el medio o con un carácter Unicode mal formado), `charge-not-paid`, `charge-paid`, `charge-already-voided`, `charge-not-voided`, `void-failed`.

No entra:
- Pantalla (T-28) ni la lectura del historial de eventos (decisión 4).
- Cerrar membresías (T-29).
- Anular varios cobros de una vez desde un canal (T-29 decide cómo lo hace dentro de su transacción).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen.
- Ningún motivo, nombre ni monto en mensajes de error técnicos ni en logs.

Caso normal
- Anular el pago de un cobro cuya fecha límite ya pasó: queda «vencido»; con fecha límite futura, «pendiente». `paid_on` vacío y un evento `payment_voided` con el motivo; el evento `payment` original sigue ahí.
- Anular un cobro pendiente: queda «anulado», con `voided_on` = hoy y su evento.
- Deshacer la anulación: vuelve a pendiente o vencido; quedan los dos eventos (anulado y deshecho).
- Ciclo completo sobre el mismo cobro: pagar, anular el pago, pagar otra vez, anular el pago, anular el cobro, deshacer, pagar. Al final: «pagado» y siete eventos en orden; ninguna fila borrada ni modificada.
- Un cobro anulado **no se vuelve a generar** al abrir la app (si T-24 ya está integrada, se prueba con su función; si no, lo cubre la ficha de T-24).
- Un cobro de una membresía cerrada se puede anular y se puede deshacer su anulación.
- Un motivo con tildes, eñes o un emoji de 200 caracteres Unicode se acepta y la base lo guarda igual.

Dato inválido o faltante
- Motivo faltante, vacío, solo espacios o solo invisibles (por ejemplo U+200B): `reason-required`.
- Motivo de 201 caracteres Unicode: `reason-too-long`. Uno de 200 con emojis (más de 200 unidades UTF-16): aceptado.
- Motivo con carácter nulo en el medio: rechazado; en los bordes se limpia, como los espacios.
- Cada celda de error de la máquina de estados: rechazada con su código, sin cambios ni eventos nuevos.
- `chargeId` inválido o de un cobro que no existe: rechazado.
- Repetir la misma operación (doble clic en «anular»): la segunda da el error de estado y no agrega otro evento.

Servicio externo caído
- Archivo bloqueado o disco lleno: `void-failed`, el cobro sigue como estaba y no hay evento suelto.
- Falla simulada entre el `UPDATE` y el evento: se deshace todo.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada celda de la máquina de estados y de cada criterio, con «hoy» inyectado.
- Verificador independiente: recibe solo la ficha. Intenta llegar a «pagado y anulado» por cualquier orden de operaciones, borrar o editar un evento a través de los canales, colar un motivo que la regla acepta y la base rechaza (o al revés), y que un anulado vuelva a generarse.
- Prueba manual: como en T-26, pasos en el PR para llamar los canales desde las herramientas de desarrollo y ver el estado en el detalle del contacto.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- Rama `feat/anular-pagos-y-cobros`. Tres operaciones con sus pruebas pueden pasar de 400 líneas: como en T-19, se acepta hasta unas 750 si cerca del 60 % son pruebas; si no, se divide en T-27a (anular y deshacer la anulación de un cobro) y T-27b (anular un pago).
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte con los conceptos nuevos (máquina de estados, contar caracteres Unicode, funciones de repositorio que se componen dentro de otra transacción).

## Decisiones de diseño (aprobadas por Gabriel el 8 dic 2026, tal como se recomendaron)

1. **Motivo limpio.** Recomendado: **guardar el motivo sin espacios ni invisibles en los bordes**, con la limpieza de contactos, que es más amplia que la lista de la base. Así todo lo que la regla acepta la base también lo acepta (nunca al revés, que daría una falla inesperada). Alternativa: guardarlo tal cual; la base ya rechaza el vacío, pero el texto queda con espacios sueltos.
2. **Fecha de la anulación.** Recomendado: **hoy, sin preguntar**. La anulación es un hecho de la app, no del cliente; la fecha del pago (que sí se pregunta) ya quedó en su evento. Alternativa: pedir la fecha; un campo más sin uso en el dashboard.
3. **Reutilizable por T-29.** Recomendado: el repositorio expone `voidCharge(db, chargeId, reason, today)` y similares **sin transacción propia**, y los handlers las envuelven. T-29 las llama dentro de la transacción del cierre. Alternativa: que T-29 escriba su propio SQL de anulación; dos lugares que pueden separarse.
4. **Historial de eventos.** Recomendado: **fuera de T-27**. El estado ya se ve en el detalle; si T-28 necesita mostrar por qué se anuló algo, agrega un canal de lectura `charges:history`. Alternativa: agregarlo aquí por si acaso, código sin uso hasta T-28.
5. **Tres canales o uno.** Recomendado: **tres canales**, uno por operación, como el resto del contrato (`plans:deactivate`, `plans:reactivate`). Alternativa: `charges:void` con un campo `kind`; menos líneas, pero mezcla validaciones distintas.
6. **Ajustes tras la verificación** (aprobados el 8 dic 2026). El tamaño del PR (~926 líneas, 70 % pruebas) se acepta sin dividir. El motivo se rechaza por largo antes de limpiarlo, porque la limpieza tarda de forma cuadrática con espacios en el medio; lo mismo se agrega a la fecha de pago de T-26. Un carácter Unicode mal formado (sustituto suelto) da `reason-invalid`. El nulo en los bordes se limpia y el salto de línea o la tabulación en el medio se aceptan.

## Riesgos

- Pagado y anulado a la vez: lo impiden la máquina de estados, la guarda del `UPDATE` y el `CHECK` de la base (tres capas); el verificador prueba todas las secuencias.
- Motivo que la regla acepta y la base rechaza: la limpieza de la regla es más amplia que la de la base y el largo se cuenta igual en las dos.
- Columna y evento desparejos: misma transacción y prueba con falla en el medio; T-34 compara totales a mano.
