# Ficha de tarea — T-26: registrar un pago

Estado: **aprobada (8 dic 2026): decisiones como se recomendaron** · CRM: CD-T-26 en `docs/plan_crm.json` · Entrega 2 · Tamaño S · Verificador independiente: **sí** · Revisión humana: **sí** (dinero y regla de negocio) · Aprobación previa: no

## Objetivo

Que el coach marque un cobro como **pagado** con su fecha de pago (flujo «Registrar un pago» de la ficha de arranque). Sin fecha no se guarda; un cobro pagado no se paga otra vez; no se acepta fecha de pago futura (D27); si hubo error, se anula después (T-27), nunca se borra (D11). Regla pura y canal, sin pantalla (T-28).

## Depende de

- T-23 integrada (columnas `paid_on`, `voided_on` y la tabla `charge_events`). D11 y D27 aprobadas.
- Antes de programar, Gabriel aprueba las decisiones de abajo.
- Le sigue T-27 (anular), que reutiliza el módulo y el canal.
- Puede ir **en paralelo con T-24**: no comparten módulo ni migración; solo las dos tocan `src/main/index.ts`, en lugares distintos.

## Punto de entrada

- Regla pura nueva `src/shared/rules/payment.ts` (`validatePayment`), exportada desde `src/shared/rules/index.ts`; usa `parseIsoDate` y `chargeStatus`.
- Módulo nuevo `src/main/charges/` con `handlers.ts` y `repository.ts`. Se puede tomar como modelo `src/main/memberships/handlers.ts` (`readId`, `readToday`, transacción `immediate`); si se reutilizan, se mueven a un lugar común en vez de copiarlos.
- Canal nuevo `charges:pay` en `src/shared/ipc.ts`, `src/main/index.ts` y `src/preload/index.ts` (puntos de entrada del CLAUDE.md).
- Tipos de la respuesta en `src/shared/charge.ts` (o en `src/shared/membership.ts`, junto a `ContactCharge`).
- Pruebas: `tests/payment-rules.test.ts` y `tests/charges-pay.test.ts`, en memoria salvo bloqueo y disco lleno (`openOnDisk()`, regla de T-61).

## Alcance

Entra:
- `charges:pay` recibe `{ chargeId, paidOn }`. En **una transacción `immediate`**:
  1. Valida la entrada: `chargeId` entero positivo; `paidOn` obligatorio, con formato y fecha real, **no posterior a hoy** (D27).
  2. Lee el cobro **dentro** de la transacción. Si no existe, si ya está pagado o si está anulado, rechaza.
  3. `UPDATE charges SET paid_on = ? WHERE id = ? AND paid_on IS NULL AND voided_on IS NULL` y comprueba que cambió exactamente una fila.
  4. Agrega a `charge_events` un evento `payment` con `occurred_on` = `paidOn`, sin motivo, y `created_on` = hoy (decisión 2 de T-23: columna y evento en la misma transacción).
  5. Devuelve el cobro actualizado con su estado («pagado»).
- Errores con código y mensaje en español: `charge-id-invalid`, `charge-not-found`, `paid-on-required`, `date-format`, `date-invalid`, `paid-on-future`, `charge-already-paid`, `charge-voided`, `payment-failed`, `today-invalid`. Si falta `chargeId` también se usa `charge-id-invalid`.

No entra:
- Anular un pago o un cobro, ni deshacer una anulación (T-27).
- Pantalla para pagar (T-28) y que el formulario proponga la fecha de hoy (T-28).
- Pagos parciales (D11) o un monto distinto al del cobro (decisión 7 de T-23: no se guarda monto).
- Pagar varios cobros de una vez.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen.
- Ningún dato personal ni monto en mensajes de error técnicos ni en logs.

Caso normal
- Un cobro pendiente pagado hoy queda «pagado», con `paid_on` = hoy y un evento `payment` con la misma fecha.
- Un cobro **vencido** pagado con fecha de hace una semana queda «pagado», con esa fecha (cuenta en los ingresos del mes de esa fecha, D13).
- Pagar antes de la fecha límite se acepta.
- Un cobro de una membresía **cerrada** se puede pagar (su deuda se mantiene, T-29).
- `memberships:listForContact` muestra el cobro como «pagado» después del pago.

Dato inválido o faltante
- Sin `paidOn`, vacío o `null`: `paid-on-required`, nada guardado.
- `paidOn` con formato malo o inexistente (`2026-02-30`): rechazado.
- `paidOn` mañana: `paid-on-future`.
- `chargeId` faltante, cero, negativo, decimal, texto o de un cobro que no existe: rechazado.
- Pagar un cobro ya pagado (también un doble clic): `charge-already-paid`; el `paid_on` y el evento originales no cambian y no se agrega un segundo evento.
- Pagar un cobro anulado: `charge-voided`, con un mensaje que dice que primero hay que deshacer la anulación (T-27).
- Campos de más en la entrada (`amountCents`, `paid_on`) se ignoran: el monto nunca viene de la interfaz.

Servicio externo caído
- Archivo bloqueado o disco lleno: `payment-failed` con mensaje claro; el cobro sigue como estaba y no hay evento suelto.
- Falla simulada entre el `UPDATE` y el evento: se deshace todo; ni columna sin evento ni evento sin columna.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio, con «hoy» inyectado.
- Verificador independiente: recibe solo la ficha. Intenta pagar dos veces, pagar un anulado, poner una fecha futura (también justo a medianoche con «hoy» inyectado), mandar un monto, y dejar columna y evento desparejos.
- Prueba manual: sin pantalla todavía; el implementador deja en el PR los pasos para probar el canal desde las herramientas de desarrollo (`window.api.payCharge(...)`) con la base de desarrollo, y Gabriel ve el cambio en el detalle del contacto.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas sin contar pruebas, rama `feat/registrar-pago`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte con los conceptos nuevos (`UPDATE ... WHERE` como guarda contra el doble pago, `changes` de una sentencia, estado más evento en una transacción).

## Decisiones de diseño (aprobadas por Gabriel el 8 dic 2026, tal como se recomendaron)

1. **Fecha de pago más vieja permitida.** Recomendado: **cualquier fecha válida hasta hoy** (desde 2000, el límite de `parseIsoDate`), incluso anterior al inicio de la membresía o a la creación del cobro: el coach puede haber recibido la plata al firmar. Alternativa: no antes del inicio de la membresía; evita errores de tipeo como 2006, pero rechaza un caso real.
2. **Cobro anulado.** Recomendado: **rechazar** (`charge-voided`); para cobrarlo, primero se deshace la anulación con motivo (T-27). Lo exige el `CHECK` de T-23 y deja el rastro de por qué volvió a valer.
3. **Qué devuelve.** Recomendado: **el cobro actualizado con su estado**, para que T-28 lo pinte sin volver a pedir la lista. Alternativa: devolver toda la lista de la persona; más datos de los necesarios.
4. **Dónde vive.** Recomendado: módulo `src/main/charges/`, que comparte T-27, y no `memberships/`, que ya tiene 250 líneas. T-24 va en `src/main/charge-generation/` para no chocar.
5. **Nombre del método del preload.** Recomendado: `payCharge({ chargeId, paidOn })`, en inglés como el resto del código.
6. **Ajustes tras la verificación** (aprobados el 8 dic 2026). Una fecha de pago con solo espacios cuenta como faltante (`paid-on-required`). Se agregan `today-invalid` (reloj ilegible, compartido con `memberships`) y `charge-id-invalid` para el cobro faltante. El mensaje «La fecha no existe en el calendario» para fechas anteriores a 2000 viene de `parseIsoDate` y se corrige en una tarea aparte, para toda la app.

## Riesgos

- Doble pago por doble clic: lo frenan la lectura dentro de la transacción y la guarda `paid_on IS NULL` en el `UPDATE`.
- Columna y evento desparejos: van en la misma transacción y una prueba fuerza la falla entre los dos.
- «Hoy» en UTC: se usa `localToday`, así una fecha de pago de esta noche no se toma como futura.
