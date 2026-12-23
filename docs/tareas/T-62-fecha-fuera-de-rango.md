# Ficha de tarea — T-62: decir que la fecha está fuera del rango aceptado (2000 a 2100)

Estado: **propuesta, pendiente de aprobación de Gabriel** · CRM: CD-T-62 en `docs/plan_crm.json` (se actualiza al aprobar) · Entrega 2 · Tamaño S · Verificador independiente: **no** (plan; la tarea no cambia qué se acepta, solo cómo se explica) · Revisión humana: **sí** (mensajes de reglas de fechas que usan cobros y pagos) · Aprobación previa: no · Depende de: T-16

Nace de la pregunta del verificador de T-26 (8 dic 2026), anotada en la decisión 6 de su ficha. No crea migraciones ni agrega dependencias.

## Objetivo

Hoy, si el coach escribe `1999-12-31` como fecha de pago, la app responde «La fecha no existe en el calendario». Esa fecha existe: lo que pasa es que la app solo acepta años de 2000 a 2100. El mensaje manda a buscar un error que no está. Con esta tarea, una fecha real pero fuera del rango lo dice con esas palabras, en todos los canales que validan fechas; una fecha imposible (`2026-02-30`) sigue diciendo que no existe en el calendario.

**Qué no resuelve:** no cambia el rango aceptado ni qué fechas se guardan. Solo cambia el mensaje y el código del error (ver la pregunta 1).

## Dónde se nota

`parseIsoDate` (`src/shared/rules/date.ts`) es el único lugar que valida una fecha, así que el mensaje llega a:

| Dónde | Qué fecha |
|---|---|
| `charges:pay` (T-26) | Fecha de pago |
| `memberships:create` y la conversión (T-19, T-20c) | Fecha de inicio de la membresía |
| `memberships:close` (T-29) | Fecha de cierre |
| `followUps:*` (T-14) | Fecha del próximo seguimiento, con su propio mensaje envolvente |
| Generación de cobros (T-24, T-25) | Fecha de inicio guardada de una membresía incompleta, en el informe de omitidas |
| Respaldo y restauración (T-37, T-40) | Fecha de una copia y «hoy» |
| `readToday` (`src/main/handler-input.ts`) | El reloj de Windows, que ya tiene su propio mensaje |

## Punto de entrada

- `src/shared/rules/date.ts`: `parseIsoDate`, los límites 2000 y 2100.
- `src/shared/rules/follow-up.ts`: `validateFollowUpDueDate`, que hoy reescribe el error con un mensaje propio.
- `src/renderer/src/charge-generation/generation-notice-view.ts`: `REASON_LABELS`, que traduce `date-format` y `date-invalid` para el informe de membresías omitidas.
- Pruebas: `tests/rules.test.ts` (la tabla de `parseIsoDate`), `tests/rules-follow-up.test.ts`, `tests/generation-notice-view.test.ts` y las que esperan códigos de fecha (`charges-pay`, `memberships-handlers`, `membership-closing`, `conversion-view`).

## Alcance

Entra:
1. **Separar los dos casos** en `parseIsoDate`: año fuera de 2000–2100 por un lado, día o mes que no existen por el otro.
2. **Código y mensaje nuevos** para el primero: `date-out-of-range` (decisión 1) con «La fecha está fuera del rango que acepta la app: el año tiene que estar entre 2000 y 2100.» (decisión 2). `date-invalid` queda solo para el calendario y `date-format` no cambia.
3. **Los años límite salen de constantes exportadas** (`MIN_YEAR`, `MAX_YEAR`), y el mensaje y las pruebas las usan, para que no se escriban dos veces (decisión 3).
4. **La fecha del seguimiento** deja de contestar «con un día que exista» cuando el problema es el rango: su mensaje envolvente distingue los dos casos (decisión 4).
5. **El informe de membresías omitidas** traduce el código nuevo con su propia etiqueta corta («fecha de inicio fuera de rango»), para no mostrar un código crudo.
6. **Las pruebas existentes que esperaban `date-invalid` para años fuera de rango** pasan a esperar el código nuevo; las de fechas imposibles no cambian.

No entra:
- Cambiar el rango aceptado (pregunta 1).
- Cambiar `date-format` o aceptar otros formatos de fecha.
- Cambiar qué hace cada canal con el error: el que rechazaba sigue rechazando igual.
- Unificar el mensaje del reloj (`today-invalid` / `clock-invalid`): eso es T-63.
- Validar fechas en la pantalla antes de llamar al canal; sigue igual.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- **Ninguna fecha que hoy se acepta se rechaza, y ninguna que hoy se rechaza se acepta.** Una prueba recorre los bordes (`1999-12-31`, `2000-01-01`, `2100-12-31`, `2101-01-01`) y comprueba el veredicto además del código.

Caso normal
- `2026-12-22` se acepta en todos los canales, como hoy.
- `2000-01-01` y `2100-12-31` se aceptan: son los bordes de adentro.

Dato inválido o faltante
- `1999-12-31`, `0001-01-01` y `2101-01-01`: `date-out-of-range` con el mensaje del rango, al registrar un pago, al crear una membresía, al cerrarla y al fijar un seguimiento.
- `2026-02-30` y `2026-13-01`: siguen con `date-invalid` y «La fecha no existe en el calendario.».
- `22/12/2026`, `hoy`, `''`, un número o un objeto: siguen con `date-format`.
- Una membresía guardada con una fecha de inicio fuera de rango aparece en el informe de omitidas con la etiqueta nueva, no con un código.
- La fecha del seguimiento fuera de rango explica el rango; la imposible sigue diciendo que el día no existe.

Servicio externo caído
- Archivo bloqueado o disco lleno: la fecha se valida antes de tocar la base, así que el mensaje que ve el coach es el del guardado y nada queda a medias.
- El informe de generación con una membresía omitida por fecha deja su línea en `errores.log` sin la fecha ni datos personales (T-47).
- Sin internet: igual.

## Verificación

- `npm run verificar` con la salida real.
- Tabla de pruebas de `parseIsoDate` con los bordes, las fechas imposibles y los formatos malos, comprobando resultado **y** código.
- Una prueba por canal que valida fechas, para que el código nuevo llegue hasta el coach y no se pierda en un envoltorio.
- Prueba manual con Playwright: escribir `1999-12-31` como fecha de pago y leer el mensaje en pantalla.
- Sin verificador independiente (plan): no cambia qué se guarda. Si al implementar cambiara algún veredicto, se detiene y se pide verificador.

## Entrega

- Rama `fix/fecha-fuera-de-rango`, PR chico.
- Resumen con los archivos tocados y la salida real de los comandos.
- Antes del merge, Gabriel explica por qué el rango existe (fechas guardadas como texto, comparadas como texto). Apunte solo si hay concepto nuevo.
- Al cerrar: T-62 en el plan y en el CRM. Obliga a generar un candidato nuevo (ver T-52).

## Decisiones de diseño (pendientes de aprobación)

1. **Código nuevo `date-out-of-range` en vez de reusar `date-invalid`.** Recomendado: **sí**. Un código por causa permite que cada pantalla elija su texto y que las pruebas distingan los dos casos. El costo es tocar los lugares que mapean códigos (hoy, solo el informe de omitidas). Alternativa: mismo código con dos mensajes; el diff es menor, pero una prueba no puede distinguir el caso y el próximo mapa de códigos volvería a mezclarlos.
2. **Texto del mensaje.** Recomendado: **«La fecha está fuera del rango que acepta la app: el año tiene que estar entre 2000 y 2100.»**. Dice el límite, así el coach sabe qué escribir. Alternativa: «La fecha es demasiado antigua o demasiado lejana»; más corto, pero deja adivinando.
3. **Límites como constantes exportadas.** Recomendado: **sí**, para que el mensaje, las pruebas y cualquier pantalla futura lean el mismo número.
4. **Mensaje propio del seguimiento.** Recomendado: **distinguir los dos casos** dentro de `validateFollowUpDueDate`, que hoy contesta siempre lo mismo. Alternativa: dejar pasar el mensaje de `parseIsoDate` tal cual; se pierde la palabra «seguimiento», que ubica al coach en el formulario.
5. **No tocar la validación de la pantalla.** Recomendado: **no agregarla**. El campo de fecha ya limita lo que se escribe y el canal es quien manda. Alternativa: avisar en la pantalla antes de enviar; duplica la regla en dos lugares.

## Riesgos

- **Cambiar sin querer qué se acepta.** Es el riesgo real de tocar una función que usan todos los canales. Por eso el criterio pide probar el veredicto además del código, con los cuatro bordes.
- **Un código nuevo que nadie traduce.** Si aparece crudo en alguna pantalla, se ve feo y no ayuda. La verificación recorre canal por canal.
- **Pruebas que esperaban el código viejo.** Son varias y el PR las toca todas; si la cuenta de líneas se pasa, se parte en dos (regla pura y pruebas, después canales y pantalla).

## Preguntas para Gabriel

1. **¿El rango sigue siendo 2000 a 2100?** No está en la ficha de arranque: salió del código de T-16. Mientras no cambie, esta tarea es solo un mensaje. Si quisieras otro rango (por ejemplo, aceptar fechas de nacimiento o historial anterior al 2000), **es una regla nueva** y va en otra tarea, con su propia revisión.
2. ¿Aprobás las 5 decisiones recomendadas, en especial la 1 (código nuevo)?
