# Ficha de tarea — T-14: reglas y canal de seguimientos

Estado: **aprobada (2 dic 2026)** · CRM: CDESK-31 · Entrega 1 · Tamaño S (media sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (regla de negocio)

## Objetivo

Que el coach pueda **fijar el próximo seguimiento** de un contacto (fecha opcional y nota corta), **marcarlo como hecho** y que la app sepa **cuáles están atrasados** (D23, D20). Es la base del dato «seguimientos atrasados» del dashboard (T-35).

## Depende de

- T-10 integrada (tabla `follow_ups` con un solo pendiente por contacto).
- D20 y D23 aprobadas.
- Contrato de canales de T-08. Si T-11 o T-13 tocan `ipc.ts` al mismo tiempo, se integra una primero.
- Fechas: `parseIsoDate` de `src/shared/rules/date.ts` (T-16).
- La usan T-15 (pipeline), T-21 (conjunto ficticio) y T-35 (dashboard).

## Punto de entrada

- Regla pura nueva en `src/shared/rules/follow-up.ts`: `validateFollowUpInput` y `isFollowUpOverdue(followUp, stage, today)`.
- Canales en `src/main/follow-ups/handlers.ts` y consultas en `src/main/follow-ups/repository.ts`.
- Pruebas: `tests/rules-follow-up.test.ts` y `tests/follow-ups-handlers.test.ts`.

## Alcance

Entra:
- `followUps:setNext`: fija o reemplaza el seguimiento pendiente de un contacto, con fecha opcional (`AAAA-MM-DD`) y nota corta **obligatoria** de una sola línea (1 a 200 caracteres). Uno próximo a la vez (D23).
- `followUps:complete`: marca el pendiente como hecho con la fecha de hoy local; opcionalmente, en la misma transacción, fija el siguiente.
- `followUps:listForContact`: el pendiente y los hechos de un contacto, del más reciente al más viejo.
- Regla de atrasado: tiene fecha, no está hecho, su fecha es **anterior a hoy** y el contacto **no** está `perdido` (D23). Sin fecha nunca está atrasado. «Hoy» entra como parámetro (D20), como en T-16.

No entra:
- Pantalla (T-15).
- El conteo del dashboard (T-35); aquí solo la regla por seguimiento.
- Recordatorios o notificaciones del sistema operativo. *Suposición: no están en el plan.*
- El bloqueo de unos 5 s por `busy_timeout` cuando otro programa tiene el archivo bloqueado: va a una tarea aparte.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea.

Caso normal
- Fijar un seguimiento con fecha y nota: queda pendiente. Fijar otro reemplaza al pendiente, sin dejar dos.
- Completar el pendiente: queda con `done_on` de hoy; completar y fijar el siguiente deja exactamente uno pendiente.
- Atrasado: fecha de ayer y contacto `negociando` → atrasado; fecha de hoy → no atrasado; fecha de ayer y contacto `perdido` → no atrasado; sin fecha → no atrasado.

Dato inválido o faltante
- Fecha inexistente o mal escrita (`2026-02-30`, `30/11/2026`): rechazada con mensaje claro.
- Nota más larga que el máximo de T-10: rechazada.
- Completar cuando no hay pendiente, o un contacto que no existe: `ok: false` con mensaje claro.

Servicio externo caído
- Si falla fijar el siguiente al completar, el pendiente **tampoco** queda como hecho (transacción).
- Disco lleno o base de solo lectura: mensaje claro y nada cambia.
- La regla de atrasado da lo mismo con zonas horarias opuestas (prueba como la de T-16).

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio.
- Verificador independiente: recibe solo esta ficha y busca la forma de dejar dos pendientes o de que un perdido cuente como atrasado.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas, rama `feat/seguimientos`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte si hay conceptos nuevos.

## Decisiones de diseño

Aprobadas por Gabriel Morales el 2 dic 2026:

1. **Fecha pasada al fijar un seguimiento:** se acepta (el coach puede anotar tarde) y queda atrasado de inmediato.
2. **Reemplazar el pendiente:** `setNext` actualiza el pendiente existente (fecha y nota); no lo marca como hecho, porque el coach solo cambió de idea.
3. **`ex_cliente` con seguimiento vencido:** sí cuenta como atrasado. Solo `perdido` se excluye (D23).
4. **Nota obligatoria:** de 1 a 200 caracteres, como exigen la migración de T-10 y D23. Sin nota no se guarda.
5. **Nota de una sola línea:** se rechazan los saltos de línea (`
` y `
`) y demás caracteres de control.
6. **Contacto `perdido`:** se le puede fijar un seguimiento, pero nunca cuenta como atrasado. Una etapa desconocida tampoco cuenta como atrasado.
7. **Entradas del canal:** solo se leen propiedades propias del objeto recibido; las heredadas por prototipo se ignoran.

## Acuerdos de cierre (2 dic 2026)

- Gabriel acepta que el PR pase de 400 líneas: el código de producción está por debajo y el resto son pruebas.
- El registro de errores de la base queda para T-47.
- El bloqueo de unos 5 s por `busy_timeout` queda fuera de alcance (ver «No entra»).

## Riesgos

- Usar `new Date()` dentro de la regla en vez de recibir «hoy»: rompe la repetibilidad (mismo riesgo que T-16).
- Que T-35 cuente atrasados con otra consulta y no con esta regla: el dashboard no coincidiría con el pipeline.
