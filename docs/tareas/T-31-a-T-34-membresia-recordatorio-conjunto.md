# Ficha de tarea — T-31 a T-34: pantalla de la membresía, recordatorio por WhatsApp y conjunto ficticio ampliado

Estado: **aprobada (10 dic 2026), con las 13 decisiones recomendadas** · CRM: CD-T-31, CD-T-32, CD-T-33 y CD-T-34 en `docs/plan_crm.json` · Entrega 2 · Revisión humana: **sí** en las cuatro (dinero, cobros o datos)

Una sola ficha para cuatro tareas, con un plan de implementación en dos pistas paralelas al final. Cada tarea conserva su propio alcance, criterios, verificación y PR; ninguna se mezcla con otra en una rama.

| Tarea | Qué entrega | Tamaño | Verificador (plan) | Depende de | Estado de sus dependencias |
|---|---|---|---|---|---|
| T-31 | Pantalla de la membresía: cambiar el día, cerrar y ver la deuda | S (ver decisión 9) | no | T-20, T-29, T-30 | integradas |
| T-32 | Canal del recordatorio por WhatsApp | M | **sí** | T-11, T-17, T-22, D29 | integradas; faltan los casos manuales de T-22 (decisión 3) |
| T-33 | Botón de recordatorio en la pantalla de cobros | S | no | T-28b, T-32 | T-28b integrada; **T-32 no** |
| T-34 | Ampliar el conjunto ficticio | S | **sí** | T-21, T-24, T-27 | integradas |

Por pedido de Gabriel (3 dic 2026), las cuatro pasan también por el verificador aunque el plan diga «no».

Ninguna de las cuatro crea migraciones, agrega dependencias ni depende de D17, D18 o D32.

---

## T-31 — Pantalla de la membresía: fecha límite, cierre y deuda

### Objetivo

En el detalle del contacto, cada membresía activa permite **cambiar el día de vencimiento** y **cerrarla**, viendo antes qué va a pasar; cada membresía muestra **su deuda**. Si el contacto queda en «cliente» sin membresías activas, puede **pasar a ex cliente** desde ahí. Usa solo canales ya verificados de T-29 y T-30.

### Punto de entrada

- `src/renderer/src/memberships/MembershipsSection.tsx` (tarjeta `MembershipCard`) y `memberships-view.ts` (funciones puras).
- `src/renderer/src/contacts/ContactDetail.tsx`: le pasa a la sección una forma de volver a pedir el contacto cuando cambia la etapa.
- Canales que se usan sin cambiarlos: `previewDayChange`, `updateMembershipDay`, `previewClose`, `closeMembership`, `becomeFormerClient`, `listMembershipsForContact` (ya están en `src/preload/index.ts`).
- Componentes base de `docs/diseno.md` (`Button`, `TextField`, `Notice`, `Tag`, `Table`) y `Amount`. Formularios en la misma tarjeta, como `ChargeActionPanel` de T-28b; **nunca** `confirm()` ni `prompt()`.
- Pruebas: `tests/memberships-view.test.ts` y archivos nuevos para las funciones puras de los formularios (por ejemplo `tests/membership-day-view.test.ts`, `tests/membership-closing-view.test.ts`).

### Alcance

**Cambiar el día** (decisión 9: PR 1)
- Botón «Cambiar día» en cada membresía activa. Formulario con el día (1 a 31) y «Ver efecto», que llama a `previewDayChange` y muestra: día actual y nuevo, próxima fecha límite y los cobros que se crean en el momento (con su mes, fecha y si nacen vencidos).
- «Confirmar» llama a `updateMembershipDay` con `expectedChargeCount` de la vista previa. Si responde `charge-count-changed`, se vuelve a pedir la vista previa y se avisa.
- Si el día elegido es el actual, no deja confirmar y dice «Es el día actual» (así nunca llega al caso de T-30 en que el reloj atrasado no avisa).
- Si la respuesta trae `warning` (reloj atrasado, D20), se muestra.

**Cerrar y deuda** (decisión 9: PR 2)
- Botón «Cerrar membresía» en cada membresía activa. Formulario con la fecha de cierre (por defecto hoy, en fecha local; no deja elegir una futura) y «Ver efecto», que llama a `previewClose` y muestra:
  - cobros que se generan hasta el cierre;
  - cobros **posteriores**, cada uno con su estado y una casilla para anularlo (los pagados y anulados se muestran sin casilla; anular un pago se hace en Cobros, decisión 2 de T-29);
  - **dos números de deuda** (nota del cierre de T-28 a T-30): la deuda hasta el cierre (`debt` de la vista previa) y, aparte, lo que suman los posteriores que **no** se marcaron para anular, que también quedan por cobrar (D9);
  - si `asksFormerClient` es verdadero, una casilla «Pasar a ex cliente», sin marcar por defecto.
- Si se marca algún posterior, el motivo es obligatorio (hasta 200 caracteres, con contador, como en T-28b).
- «Confirmar» llama a `closeMembership` con `expectedPosteriorChargeIds` de la vista previa. Si responde `posterior-charges-changed`, se vuelve a pedir la vista previa y se avisa.
- Después de cerrar: la tarjeta muestra «Cerrada el …» sin botones, y si el contacto cambió de etapa, el detalle lo muestra sin recargar a mano.
- **Deuda en cada tarjeta** (activa o cerrada): cantidad y total de sus cobros pendientes y vencidos, con una función pura que suma `amount_cents` enteros de los estados que ya calcula el canal (decisión 7). Sin deuda: «Al día».
- **Pasar a ex cliente después** (decisión 8): si el contacto está en «cliente» y no le queda ninguna membresía activa, la sección muestra «Pasar a ex cliente», que llama a `becomeFormerClient`.
- Todos los códigos de error de los canales se muestran con su mensaje, incluidos `expected-posterior-invalid`, `become-former-client-invalid`, `void-charge-not-allowed`, `former-client-not-allowed`, `membership-already-closed`, `membership-closed`, `day-invalid`, `closed-on-future`, `reason-invalid` y `reason-too-long`.
- Después de cada acción, las membresías se vuelven a pedir (no se edita a mano en la pantalla).

No entra:
- Pagar o anular cobros desde el detalle (decisión 10; sigue en Cobros).
- Botón de recordatorio en el detalle (T-33 lo pone solo en Cobros).
- Reabrir una membresía (D28), cambiar inicio, precio o plan (D6, D7).
- Cambiar canales o reglas del proceso principal. Si hace falta, se detiene y se pregunta.
- Renombrar o mover las funciones de `memberships-view.ts` que importa la pantalla de cobros (`chargeStatusView`, `formatDueOn`, `formatPeriod`).

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Ningún nombre, monto ni motivo en logs o errores técnicos.

Caso normal
- Cambiar el día de 15 a 5 en una membresía con cobros hasta diciembre: la vista previa dice cuándo vence enero; al confirmar, la tarjeta dice «Vence el día 5» y los cobros existentes no cambian.
- Un día que crea un cobro en el momento: la vista previa lo anuncia y, al confirmar, aparece en la tabla.
- Cerrar hoy sin anular nada: la tarjeta queda «Cerrada», la deuda incluye los posteriores y el contacto sigue en «cliente» si no se marcó la casilla.
- Cerrar anulando un posterior con motivo: ese cobro queda anulado y deja de contar como deuda.
- Cerrar la última membresía marcando «Pasar a ex cliente»: el detalle muestra la etapa nueva.
- Cliente sin membresías activas: «Pasar a ex cliente» funciona y desaparece después.
- Estados con ícono y texto; montos con el formato de `docs/diseno.md`.

Dato inválido o faltante
- Día vacío, 0, 32, decimal o texto: no deja ver el efecto ni confirmar; si igual llega al canal, se muestra `day-invalid`.
- Fecha de cierre vacía o futura: no deja confirmar; si igual llega, se muestra el error del canal.
- Posterior marcado sin motivo, con solo espacios o con más de 200 caracteres: no deja confirmar.
- Vista previa vieja (otro cobro generado entre medio): `charge-count-changed` o `posterior-charges-changed`, se vuelve a pedir la vista previa y no se guarda nada.
- Doble clic en confirmar: el botón queda desactivado mientras se guarda; si igual llegan dos, al cerrar la segunda muestra el error del canal; al cambiar el día la segunda responde éxito sin cambios (T-30), porque el día ya es el pedido. En ambos casos la tarjeta queda bien.

Servicio externo caído
- Archivo bloqueado o disco lleno al cambiar el día o cerrar: mensaje del canal; la membresía y sus cobros siguen como estaban.
- Falla al cargar la vista previa: mensaje claro y reintentar; no se muestra un número de deuda a medias.

### Verificación

- `npm run verificar` con la salida real en cada PR.
- Pruebas de las funciones puras: qué botones se muestran según estado de la membresía y etapa del contacto, textos de la vista previa, las dos deudas (con montos calculados a mano), validación del formulario y traducción de cada código de error.
- Prueba manual con Playwright y `appData` temporal: cambiar el día, cerrar con y sin anular, pasar a ex cliente (en el cierre y después), errores y doble clic. Con el conjunto de T-34 si ya está integrado.

### Entrega

- Ramas `feat/membresia-cambiar-dia` (PR 1) y `feat/membresia-cerrar-deuda` (PR 2), cada PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar el PR 2.

---

## T-32 — Armar el recordatorio y su canal

### Objetivo

Un canal que, a partir de un cobro pendiente o vencido, arma el mensaje fijo de D29 (nombre, monto y fecha límite), valida el teléfono del contacto con la regla de T-11, confirma que el enlace sea de WhatsApp y lo abre con `shell.openExternal`. **No cambia ningún dato.** Además, la lista de cobros dice, sin exponer el teléfono, si cada fila se puede recordar y por qué no.

### Punto de entrada

- `src/main/whatsapp/link.ts` (T-22): `buildWhatsAppLink`, `isWhatsAppLink`, `buildReminderText`.
- `normalizePhone` de `src/shared/rules/contact.ts` (T-11): **la única regla del teléfono** (decisión 3).
- `findChargeById` y `chargeStateOf` de `src/main/charges/repository.ts`; `chargeStatus` de `src/shared/rules/billing.ts`; `localToday` de `src/main/clock.ts`.
- `src/main/charges/list.ts` y `src/shared/charge-list.ts` (T-28a): campo nuevo en cada fila (decisión 1).
- Canal nuevo en `src/shared/ipc.ts`, `src/main/index.ts` y `src/preload/index.ts`.
- Pruebas: `tests/whatsapp-link.test.ts`, archivo nuevo `tests/reminders.test.ts` y `tests/charges-list.test.ts`.

### Alcance

Entra:
- **`reminders:open`** `{ chargeId }` → `openReminder` en `window.api`. En orden:
  1. valida: id entero positivo (`charge-id-invalid`);
  2. lee el cobro, su membresía y su contacto; si no existe, `charge-not-found`;
  3. calcula el estado con «hoy» local; si está pagado o anulado, `charge-not-remindable`;
  4. teléfono vacío: `phone-missing`; teléfono que no pasa `normalizePhone`: `phone-invalid`;
  5. arma el texto de D29 (decisión 2) con el nombre del contacto, el monto con formato de colones y la fecha límite en palabras (decisión 4);
  6. arma el enlace y lo revisa con `isWhatsAppLink`; si no pasa, `link-rejected` y no se abre nada;
  7. llama a `openExternal` con un tiempo máximo de 10 s y **sin reintentos** (decisión 5): si lanza error, `whatsapp-open-failed`; si se pasa del tiempo, `whatsapp-open-timeout`;
  8. devuelve éxito sin escribir nada en la base (decisión 6).
- `openExternal` se recibe como parámetro del manejador; `src/main/index.ts` le pasa `shell.openExternal`. Las pruebas pasan uno falso y nunca abren nada.
- **Campo nuevo en cada fila de `charges:list`**: `reminder_blocked_by`, con `null` (se puede recordar), `'phone-missing'`, `'phone-invalid'` o `'charge-not-remindable'` (pagado o anulado), calculado en el proceso principal con las mismas reglas del canal. La fila **no** trae el teléfono.
- Un solo `normalizePhone`: se borra el de `link.ts` y `buildWhatsAppLink` usa el de `shared` (decisión 3). `link.ts` queda sin comentarios.
- Se borra `scripts/t22-whatsapp.mjs` después de que Gabriel corra los casos 1 a 3 de T-22 (decisión 3). Los resultados se anotan en `docs/pruebas/T-22-whatsapp.md`.
- Errores: `charge-id-invalid`, `charge-not-found`, `charge-not-remindable`, `phone-missing`, `phone-invalid`, `link-rejected`, `whatsapp-open-failed`, `whatsapp-open-timeout`, `today-invalid`, `reminder-failed`. Mensajes en español, sin nombre, teléfono ni monto.

No entra:
- Botón en la interfaz (T-33).
- Guardar que se envió o se intentó un recordatorio (decisión 6).
- Que el coach edite el mensaje (D29).
- Detectar si hay internet o si WhatsApp está instalado (T-22: `openExternal` no lo informa).
- Otros enlaces (`api.whatsapp.com`, `whatsapp://`) y adjuntos.
- Cambiar `setWindowOpenHandler` ni `will-navigate` de `src/main/index.ts`: siguen negando todo.

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Ni el enlace, ni el teléfono, ni el nombre, ni el monto aparecen en logs o errores técnicos.

Caso normal
- Cobro pendiente de un contacto con teléfono de 8 dígitos: se abre `https://wa.me/506XXXXXXXX?text=…` con el texto de D29; decodificado, el texto trae el nombre, el monto y la fecha límite exactos.
- Cobro vencido: el mismo texto fijo, con su fecha límite.
- Teléfono con código de país (`+1 …`): el enlace usa esos dígitos.
- Nombre con tildes, ñ, `&`, `#` o `?`: el texto llega completo.
- Abrir dos veces el mismo recordatorio: no cambia ningún dato (la base queda igual, comprobado con el conteo de cambios de SQLite).
- `charges:list` trae `reminder_blocked_by` correcto en los cuatro estados y con y sin teléfono; `count` y `totalCents` no cambian.

Dato inválido o faltante
- `chargeId` faltante, 0, negativo, decimal o texto: `charge-id-invalid`, sin consultar.
- Cobro inexistente: `charge-not-found`.
- Cobro pagado o anulado: `charge-not-remindable`, no se abre nada.
- Contacto sin teléfono: `phone-missing`; teléfono guardado que no pasa la regla: `phone-invalid`; en ningún caso se llama a `openExternal`.
- Un enlace que no pase `isWhatsAppLink` (forzado en la prueba): `link-rejected`, no se abre nada.

Servicio externo caído
- `openExternal` lanza error (sin programa para abrir enlaces): `whatsapp-open-failed`, sin cambios en la base.
- `openExternal` no responde en 10 s: `whatsapp-open-timeout`, sin reintentar.
- Sin internet o sin WhatsApp Desktop: `openExternal` resuelve igual; el éxito no afirma que se envió (el texto honesto lo pone T-33).
- Archivo bloqueado al leer el cobro: `reminder-failed`, no se abre nada.

### Verificación

- `npm run verificar` con la salida real en el PR.
- Pruebas automáticas de cada criterio con «hoy» inyectado y `openExternal` falso que registra lo que recibe.
- Verificador independiente con solo la ficha: intenta abrir algo que no sea WhatsApp, recordar un cobro pagado o anulado, colar ids raros, encontrar datos personales en logs o errores, y que la lista y el canal opinen distinto sobre el mismo cobro.
- Manual: Gabriel corre los casos 1 a 3 de T-22 antes de borrar el script; prueba por `window.api.openReminder` con Playwright y `appData` temporal.

### Entrega

- Rama `feat/recordatorio-whatsapp`, PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar.

---

## T-33 — Botón de recordatorio en cobros pendientes y vencidos

### Objetivo

En la pantalla de cobros, cada fila pendiente o vencida tiene «Recordar por WhatsApp». Si no se puede recordar, el botón está desactivado y dice por qué, en texto visible. Al usarlo, la app avisa con honestidad lo que sabe y lo que no.

### Punto de entrada

- `src/renderer/src/charges/ChargesScreen.tsx` (columna de acciones) y `charges-view.ts` (textos y reglas puras).
- Canal `openReminder` y campo `reminder_blocked_by` de T-32.
- Pruebas: `tests/charges-view.test.ts`.

### Alcance

Entra:
- Botón «Recordar por WhatsApp» en filas **pendientes y vencidas**, junto a «Registrar pago» y «Anular cobro». No abre panel: llama al canal directo.
- `reminder_blocked_by` distinto de `null`: botón desactivado con el motivo en texto visible y unido al botón (`aria-describedby`): «Sin teléfono» o «Teléfono no válido». Las filas pagadas y anuladas no muestran el botón.
- Mientras se abre, el botón de esa fila queda desactivado y dice «Abriendo…».
- Éxito: aviso «Se intentó abrir WhatsApp con el mensaje escrito. Si no se abrió, revisá tu conexión o que WhatsApp esté instalado.» (redacción de la conclusión de T-22). No afirma que se envió.
- Error: aviso con el mensaje del canal.
- La lista **no** se vuelve a pedir después del recordatorio (no cambió nada).

No entra:
- Botón en el detalle del contacto o en la membresía.
- Mostrar el teléfono o el texto del mensaje en la pantalla.
- Cambiar `ChargeActionPanel` ni los tipos `ChargeActionKind`: el recordatorio no es una acción de panel.
- Editar `memberships-view.ts` (solo se importa).

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**

Caso normal
- Fila pendiente o vencida con teléfono: el botón está activo; al usarlo se llama a `openReminder` con el id de esa fila y aparece el aviso honesto.
- Filas pagadas y anuladas: sin botón.
- El nombre accesible del botón incluye contacto y mes, como las demás acciones de la fila.

Dato inválido o faltante
- Contacto sin teléfono: botón desactivado con «Sin teléfono» visible.
- Si igual llega un error del canal (por ejemplo, el cobro se pagó en otra ventana): aviso con su mensaje.
- Doble clic: una sola llamada mientras la primera no termina.

Servicio externo caído
- `whatsapp-open-failed` o `whatsapp-open-timeout`: aviso con el mensaje del canal; la lista y los cobros no cambian.

### Verificación

- `npm run verificar` con la salida real en el PR.
- Pruebas de las funciones puras: botón por estado, motivo por `reminder_blocked_by`, textos de éxito y error.
- Prueba manual con Playwright y `appData` temporal, con `shell.openExternal` reemplazado en el proceso principal del lanzador para no abrir WhatsApp: activo, desactivado con motivo, doble clic, error simulado. Gabriel prueba una vez en su máquina con WhatsApp real.

### Entrega

- Rama `feat/boton-recordatorio`, PR de menos de 400 líneas sin contar pruebas.
- Apunte al cerrar (o junto al de T-32, si no hay conceptos nuevos).

---

## T-34 — Ampliar el conjunto ficticio

### Objetivo

Que `npm run dev:ficticio` cargue cobros en cada estado, una membresía cerrada con deuda, un ex cliente y meses sin abrir, con **totales calculados a mano** que coinciden con lo que devuelve `charges:list`. Es la base del criterio 3 de la Entrega 2 (el dashboard de T-35 se compara contra estos totales).

### Punto de entrada

- `src/main/dev/fictitious-data.ts` (T-21): agregar piezas con los manejadores existentes, **sin SQL propio** (la prueba «el módulo no escribe SQL propio» sigue en pie).
- Manejadores a usar: `payChargeHandler`, `voidPaymentHandler`, `voidChargeHandler` (`src/main/charges/handlers.ts`), `previewCloseHandler` y `closeMembershipHandler` (`src/main/memberships/closing.ts`), `becomeFormerClientHandler` (`src/main/contacts/handlers.ts`), `generateMissingCharges` (`src/main/charge-generation/generate.ts`) y `listChargesHandler` (`src/main/charges/list.ts`) solo en las pruebas.
- Pruebas: `tests/fictitious-data.test.ts`.

### Alcance

Entra:
- Al menos un cobro **pendiente**, uno **vencido**, uno **pagado**, uno **anulado** y uno con **pago anulado** (que vuelve a pendiente o vencido).
- Una membresía **cerrada con un cobro vencido** que sigue como deuda (D9).
- Un **ex cliente**, cerrando su única membresía con `closeMembership` y `becomeFormerClient: true` (decisión de T-29).
- **Meses sin abrir** (decisión 11).
- Un cliente **sin teléfono** con un cobro por cobrar, para probar el botón desactivado de T-33.
- Se conservan las piezas de T-21 (inicio el día 31, plan inactivo, seguimientos), salvo lo que esta ficha cambie a propósito.
- Una tabla de **totales a mano** en la prueba: cantidad y total en céntimos de cada filtro de `charges:list` (`por-cobrar`, `vencido`, `pagado`, `anulado`, `todos`) con un «hoy» fijo, escrita como números literales, no calculada con el código que se prueba.

No entra:
- Cambiar manejadores, reglas o canales.
- Datos de salud (D18) ni datos reales: todo nombre lleva «Ficticio» o «Ficticia» y los teléfonos siguen el patrón `1000 00NN`.
- El dashboard (T-35).

### Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**

Caso normal
- Con «hoy» fijo, la base cargada tiene los estados de la lista de arriba, y `charges:list` devuelve para cada filtro exactamente la cantidad y el total de la tabla a mano.
- El ex cliente está en «ex cliente», con su membresía cerrada y el cambio en el historial de etapas.
- La membresía cerrada con cobro vencido aparece en «Por cobrar» con la marca «membresía cerrada».
- Al arrancar con `npm run dev:ficticio`, la generación al abrir crea los cobros de los meses sin abrir sin mostrar aviso: el de T-25 solo aparece cuando hay problemas.
- Dos cargas con el mismo «hoy» dan el mismo contenido salvo los id; arrancar dos veces no duplica.

Dato inválido o faltante
- Si un manejador rechaza una pieza nueva, la carga dice cuál falló y no deja nada a medias (como en T-21).
- Con un «hoy» inválido no carga nada y lo dice.

Servicio externo caído
- Disco lleno o archivo bloqueado a mitad de la carga: no queda nada a medias y `datos.db` no se toca (pruebas de T-21, que siguen pasando).

### Verificación

- `npm run verificar` con la salida real en el PR.
- Verificador independiente con solo la ficha: recalcula los totales a mano desde los datos cargados, busca un estado que falte, un nombre o teléfono que parezca real y SQL escrito en el módulo.
- Manual: `npm run dev:ficticio` (o el lanzador con `appData` temporal) y revisar Cobros con cada filtro contra la tabla.

### Entrega

- Rama `feat/ampliar-conjunto-ficticio`, PR de menos de 400 líneas sin contar pruebas.
- Apunte si hubo conceptos nuevos.

---

## Decisiones de diseño (aprobadas el 10 dic 2026, las recomendadas)

**T-32**
1. **Cómo sabe la pantalla que falta el teléfono.** La fila de `charges:list` no trae el teléfono. Recomendado: **campo `reminder_blocked_by` en cada fila**, calculado en el proceso principal con las mismas reglas del canal; el teléfono no sale del proceso principal y el verificador de T-32 lo cubre. Alternativa: que el botón esté siempre activo y el canal responda `phone-missing`; incumple la ficha de arranque («sin teléfono válido el botón se desactiva y dice por qué»).
2. **Texto exacto de D29.** El de T-22 es provisional y dice «vence el», que suena mal en un cobro vencido. Recomendado: **«Hola {nombre}: te escribo para recordarte el pago de {monto}, con fecha límite el {fecha}. ¡Gracias!»**, con el nombre completo como está guardado (partir nombres es adivinar). Sirve igual para pendientes y vencidos. Gabriel puede cambiar la redacción al aprobar; T-32 la fija en una prueba.
3. **Una sola regla del teléfono y el script de T-22.** Hay dos `normalizePhone` (T-11 en `shared` y T-22 en `link.ts`) y no aceptan lo mismo (por ejemplo, el prefijo `00`). Recomendado: **usar solo la de `shared`**, que es la que valida lo que se guarda (apunte de T-11). El script `scripts/t22-whatsapp.mjs` carga `link.ts` directo y dejaría de funcionar: Gabriel corre los casos 1 a 3 de T-22 **antes** de que empiece T-32 (unos 10 minutos), anota los resultados, y T-32 borra el script. Aprobar esta ficha es aprobar ese borrado.
4. **Formato del monto y la fecha en el mensaje.** El formato de colones vive en la interfaz (`money-format.ts`), y el mensaje se arma en el proceso principal. Recomendado: **una función en `src/main/whatsapp/` con el mismo `Intl.NumberFormat('es-CR')`, y una prueba que confirme que da lo mismo que `formatMoney`** para varios montos. Moverlo a `shared` tocaría archivos de la pista B al mismo tiempo; se puede hacer después en una tarea aparte. Fecha en palabras: «5 de diciembre de 2026».
5. **Tiempo máximo y reintentos.** Recomendado: **10 s y ningún reintento**. Reintentar podría abrir dos chats; el coach puede volver a apretar el botón.
6. **Guardar el recordatorio.** Recomendado: **no guardar nada**. La ficha de arranque dice que la app no sabe si se envió y que abrirlo otra vez no cambia datos; guardarlo pediría una migración.

**T-31**

7. **Deuda de la tarjeta.** Recomendado: **función pura en la interfaz** que suma en enteros los cobros pendientes y vencidos que ya trae `listMembershipsForContact` con su estado calculado en el proceso principal. Así T-31 no cambia canales y no compite con T-32 en `src/main/`. Alternativa: agregar la deuda al canal; obliga a verificador y a tocar el proceso principal.
8. **Dónde va «Pasar a ex cliente» después del cierre.** Recomendado: **en la sección de membresías**, visible solo si el contacto está en «cliente» y no le queda ninguna activa. Alternativa: en la sección de etapa; mezcla un cambio que exige motivo con los cambios libres de D21.
9. **Dos PR.** La pantalla tiene dos formularios con vista previa, validación y errores; T-28b, con algo parecido, llegó a unas 950 líneas. Recomendado: **PR 1 cambiar el día; PR 2 cerrar, deuda y ex cliente**, en la misma pista, uno después del otro. El tamaño sigue siendo el de una tarea del plan.
10. **Acciones de cobro en el detalle** (pendiente desde la decisión 6 de T-28). Recomendado: **no**; pagar y anular siguen en Cobros, así T-31 no crece ni duplica T-28b.

**T-34**

11. **Meses sin abrir.** La app solo sabe que no se abrió por `last_seen_on`. Recomendado: **cargar el conjunto con los manejadores usando un «hoy de carga» 3 meses antes del día real y dejar `last_seen_on` en esa fecha**, para que la generación al abrir (T-24) cree los cobros que faltan, como le pasaría al coach. Las pruebas cargan con un «hoy» fijo, corren `generateMissingCharges` y recién ahí comparan con la tabla a mano. Alternativa: escribir `last_seen_on` por SQL; rompe la regla de T-21 de no escribir SQL en el módulo.
12. **Solo cantidad y total en las pruebas de T-34.** Recomendado: **comparar `count` y `totalCents` de `charges:list`, no las filas enteras**, porque T-32 agrega un campo a cada fila en paralelo; así ninguna de las dos rompe las pruebas de la otra.

**Plan**

13. **Orden de la pista B.** Recomendado: **T-34 antes que T-31**: T-34 es S, tiene verificador y deja listo el ex cliente y la membresía cerrada para la prueba manual de T-31 y de T-33.

---

## Plan de implementación en paralelo

Lo usa el planificador para delegar en el `implementador` y el `verificador`. Dos pistas, un implementador por pista. Ninguna tarea tiene migración, así que no hay orden de migraciones que respetar.

### Paso 0, antes de lanzar nada

1. Gabriel aprueba esta ficha y sus decisiones (o las cambia).
2. Gabriel corre los casos 1 a 3 de T-22 con el script y anota los resultados en `docs/pruebas/T-22-whatsapp.md` (decisión 3).
3. El planificador integra esta ficha sola, en un PR de docs (`docs/ficha-t31-a-t34`), para que las dos pistas partan de un `main` que la tiene y ningún implementador la commitee.
4. Se crea el worktree de la pista B: `C:\dev\coachapp-t34` (C mayúscula) desde `origin/main` actualizado, con `npm ci` y `node node_modules/electron/install.js`. La pista A trabaja en `C:\dev\coachapp`.

### Las dos pistas

| Pista | Carpeta | Orden | Verificador |
|---|---|---|---|
| A | `C:\dev\coachapp` | T-32 → T-33 | después de cada una |
| B | `C:\dev\coachapp-t34` | T-34 → T-31 (PR 1) → T-31 (PR 2) | después de cada PR |

- **T-33 empieza cuando T-32 está integrada**: necesita su canal y su campo, y probarlas juntas sobre algo que todavía cambia es buscar errores.
- **T-31 empieza cuando T-34 está integrada** (decisión 13). La pista B crea la rama de T-31 desde `origin/main` actualizado, en el mismo worktree.
- Cada pista avanza sin esperar a la otra, salvo en los puntos de integración de abajo.

### Qué archivos toca cada tarea

| Tarea | Archivos que puede tocar | No toca |
|---|---|---|
| T-32 | `src/main/whatsapp/`, archivo nuevo del canal en `src/main/`, `src/main/charges/list.ts`, `src/shared/charge-list.ts`, `src/shared/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts`, `scripts/t22-whatsapp.mjs` (borrar), `docs/pruebas/T-22-whatsapp.md`, sus pruebas | `src/renderer/` |
| T-33 | `src/renderer/src/charges/ChargesScreen.tsx`, `charges-view.ts`, `ChargesScreen.module.css`, `tests/charges-view.test.ts` | `src/main/`, `src/shared/`, `memberships-view.ts`, `ChargeActionPanel.tsx` |
| T-34 | `src/main/dev/fictitious-data.ts`, `tests/fictitious-data.test.ts` | Manejadores, reglas, canales |
| T-31 | `src/renderer/src/memberships/`, `src/renderer/src/contacts/ContactDetail.tsx` (y su CSS), sus pruebas | `src/main/`, `src/shared/`, `src/renderer/src/charges/` |

Los únicos archivos que dos pistas pueden tocar a la vez son los íconos (`src/renderer/src/assets/icons/lucide-icons.tsx`, `src/renderer/src/components/Icon.tsx`), si T-31 y T-33 necesitan uno nuevo, y `tests/support/`. Regla: **no se modifica lo que ya existe en esos archivos, solo se agrega**; la segunda pista en integrarse hace rebase y conserva las líneas de las dos. Si un implementador necesita tocar un archivo fuera de su fila, se detiene y avisa al planificador.

### Puntos de integración

1. **T-32 y T-34** pueden integrarse en cualquier orden: no comparten archivos. T-34 compara solo `count` y `totalCents` (decisión 12), así que el campo nuevo de T-32 no rompe sus pruebas.
2. **Antes de lanzar T-33**: T-32 integrada y `C:\dev\coachapp` actualizado desde `origin/main`.
3. **Antes de lanzar T-31**: T-34 integrada y la rama de T-31 creada desde `origin/main` actualizado.
4. **T-31 y T-33** pueden estar abiertas a la vez. Si las dos agregan íconos, la segunda hace rebase antes del merge. El rebase y `push --force-with-lease` los autoriza Gabriel (los subagentes no pueden).
5. Antes de cada merge: CI en verde, verificador sin hallazgos abiertos y Gabriel explica el cambio.

### Pruebas manuales en paralelo

- Las dos carpetas comparten `%APPDATA%\coachapp-dev`. Si las dos pistas corren `npm run dev:ficticio` a la vez, una encuentra `datos-ficticios.db` bloqueado. Por eso las pruebas manuales de los implementadores van con el lanzador de Playwright y `appData` temporal, nunca con `npm run dev` ni `npm run dev:ficticio`.
- Las pruebas de Vitest se corren desde `C:\dev\coachapp` o `C:\dev\coachapp-t34`, con C mayúscula.
- Nadie usa `shell.openExternal` real en pruebas automáticas; en las manuales del implementador se reemplaza en el lanzador. WhatsApp real lo prueba solo Gabriel.

### Al cerrar

- Apunte de cada tarea en `docs/apuntes/` (T-31 al cerrar su PR 2).
- Marcar T-31 a T-34 como integradas en `docs/plan.md` y `docs/plan_crm.json`, en un PR de docs, con las decisiones que tocan otras tareas: el texto final de D29, el campo `reminder_blocked_by` y la tabla de totales a mano que usará T-35.
- Borrar el worktree `C:\dev\coachapp-t34`.

## Riesgos

- **Que el recordatorio abra algo que no es WhatsApp:** `isWhatsAppLink` revisa el enlace final justo antes de abrir, y el verificador de T-32 lo ataca.
- **Datos personales en logs:** el enlace lleva teléfono y nombre; nunca se registra ni va en un error técnico.
- **Que la lista y el canal opinen distinto sobre si se puede recordar:** los dos usan la misma función de T-32; una prueba lo fija con el mismo cobro.
- **Que el mensaje prometa algo que la app no sabe:** el aviso de éxito dice «se intentó abrir», nunca «se envió».
- **Que T-31 crezca:** dos PR (decisión 9); si uno pasa de 400 líneas sin pruebas, se detiene y se avisa.
- **Totales a mano que dependen de la fecha:** las pruebas de T-34 fijan «hoy»; con otro día, pendiente y vencido cambian, y eso es correcto.
- **Conflictos entre pistas:** tabla de archivos de arriba; lo que esté fuera de su fila se consulta antes.
