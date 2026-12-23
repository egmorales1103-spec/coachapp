# Ficha de tarea — T-63: una sola forma de leer «hoy» en todos los canales

Estado: **propuesta, pendiente de aprobación de Gabriel** · CRM: CD-T-63 en `docs/plan_crm.json` (se actualiza al aprobar) · Entrega 2 · Tamaño S · Verificador independiente: **no** (plan; no cambia qué se guarda) · Revisión humana: **sí** (D20, «hoy» es regla de negocio) · Aprobación previa: no · Depende de: T-14 y T-26

Nace del hallazgo de la integración de T-24 y T-26 (8 dic 2026), anotado en el apunte de T-24. No crea migraciones ni agrega dependencias.

## Objetivo

Al integrar T-26, la lectura de «hoy» quedó en un solo lugar, `src/main/handler-input.ts`, y la usan cobros, membresías, dashboard, recordatorios, respaldo y restauración. Pero `src/main/follow-ups/handlers.ts` conserva su propia copia, con **otro código** (`clock-invalid` en vez de `today-invalid`) y **otro mensaje**. El mismo reloj roto se explica de dos maneras según la pantalla, y D20 («hoy» es la fecha local de Windows) vive en dos funciones que pueden separarse más. Con esta tarea queda una sola.

**Qué no resuelve:** no detecta un reloj adelantado (D20 dice que no se puede) ni cambia qué hace cada canal cuando el reloj falla.

## Qué hay hoy

| Dónde | Código | Mensaje |
|---|---|---|
| `src/main/handler-input.ts` (cobros, membresías, dashboard, recordatorio, respaldo, restauración, generación) | `today-invalid` | «No se pudo leer la fecha de la computadora. Revisá el reloj.» |
| `src/main/follow-ups/handlers.ts` (4 llamadas) | `clock-invalid` | «La fecha de la computadora no es válida. Revisá la fecha de Windows.» |

`today-invalid` ya viaja además como «problema» del vigilante del día en `errores.log` (T-47).

## Punto de entrada

- `src/main/handler-input.ts`: `readToday`, la que queda.
- `src/main/follow-ups/handlers.ts`: la función local que se borra, y sus 4 llamadas.
- Pruebas: `tests/follow-ups-handlers.test.ts`, `tests/follow-ups-pending.test.ts`, `tests/follow-up-view.test.ts` (la fila del mapa de códigos) y `tests/error-log-flows.test.ts` si cambia el texto del problema.

## Alcance

Entra:
1. **Borrar la `readToday` de seguimientos** y usar la de `handler-input` en sus cuatro canales.
2. **Un solo código, `today-invalid`** (decisión 1), y un solo mensaje (decisión 2).
3. **Actualizar las pruebas** que esperaban `clock-invalid`, incluida la fila del mapa de códigos de la pantalla del contacto.
4. **Dejar escrito, en el resumen del PR, que `readToday` es el único lugar donde se lee «hoy»** en el proceso principal, para que la próxima tarea no vuelva a copiarla.

No entra:
- `src/main/dev/fictitious-data.ts`, que lee la fecha con `parseIsoDate` y lanza un error: es solo de desarrollo y nunca llega al coach (decisión 3).
- `src/main/restore/restore.ts`, que valida «hoy» y registra `restore-date-invalid` antes de devolver `restore-failed`: ahí el reloj roto no se le explica al coach como tal, porque la restauración ya está en curso (decisión 3).
- Las llamadas a `parseIsoDate` sobre fechas **guardadas** (nombre de una copia, fecha de inicio de una membresía): no son «hoy».
- El aviso de reloj atrasado de T-24 y T-25, que es otro caso y ya está unificado.
- Cambiar el mensaje de T-62 para fechas fuera de rango.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Después del cambio, `clock-invalid` no aparece en `src/`.
- Ningún canal cambia de comportamiento: el que rechazaba con el reloj roto sigue rechazando y no guarda nada.

Caso normal
- Con el reloj bien, registrar un seguimiento, completarlo, fijar el próximo y listar los pendientes funciona igual que antes, y los atrasados se calculan con la misma fecha.
- Los demás canales (cobros, dashboard, respaldo) no cambian.

Dato inválido o faltante
- Con «hoy» ilegible (`'ayer'`, `''`, `'2026-02-30'`), los cuatro canales de seguimientos responden `today-invalid` con el mensaje único y no leen ni guardan nada.
- Con «hoy» fuera del rango 2000–2100: el mismo código. Si T-62 ya está integrada, el mensaje interno distingue la causa, pero el coach sigue viendo que hay que revisar el reloj.
- La pantalla del contacto sigue mostrando el aviso general (sin pegarlo a un campo) con el código nuevo.

Servicio externo caído
- Archivo bloqueado o disco lleno: «hoy» se lee antes de tocar la base; el mensaje que ve el coach es el del guardado.
- El vigilante del día con el reloj roto deja su línea en `errores.log` con el mismo problema que hoy y sin datos personales (T-47).
- Sin internet: igual.

## Verificación

- `npm run verificar` con la salida real.
- Pruebas de los cuatro canales de seguimientos con el reloj ilegible, esperando `today-invalid`.
- Una búsqueda en `src/` que confirme que `clock-invalid` ya no existe y que `readToday` se importa, no se redefine.
- Prueba manual con Playwright: con el reloj simulado roto, abrir «Seguimientos» y leer el aviso.
- Sin verificador independiente (plan): el canal no cambia lo que guarda. Si al implementar apareciera un cambio de comportamiento, se detiene y se pide verificador.

## Entrega

- Rama `refactor/unificar-lectura-de-hoy`, PR chico.
- Resumen con los archivos tocados, la salida real de los comandos y la frase de que `readToday` es el único lugar.
- Antes del merge, Gabriel explica por qué «hoy» se lee en el proceso principal y se pasa a las reglas, en vez de que cada regla mire el reloj.
- Al cerrar: T-63 en el plan y en el CRM. Obliga a generar un candidato nuevo (ver T-52).

## Decisiones de diseño (pendientes de aprobación)

1. **Qué código queda: `today-invalid`.** Recomendado: **sí**. Lo usan todos los demás canales y ya está en el registro de errores; cambiarlo al revés tocaría diez archivos en vez de uno. Alternativa: `clock-invalid`, que se lee mejor en español, pero obliga a renombrar todo lo demás.
2. **Qué mensaje queda.** Recomendado: **uno solo, «No se pudo leer la fecha de la computadora. Revisá la fecha y la hora en Windows.»**, que toma del de seguimientos la parte útil (decir dónde mirar). Alternativa a: dejar el actual de `handler-input` sin tocar, con «Revisá el reloj»; es un cambio menos, pero «el reloj» no dice dónde. Alternativa b: un mensaje por canal; es volver al problema de origen.
3. **Qué queda fuera.** Recomendado: **el conjunto ficticio y la restauración**, como está escrito arriba. Alternativa: unificarlo todo; agranda el PR y mezcla un error de soporte con uno que el coach puede resolver.
4. **Los apuntes viejos.** Recomendado: **no reescribir** el apunte de T-14, que menciona `clock-invalid`: es historia de lo que se hizo ese día. El cambio queda registrado en el plan y en el apunte de esta tarea, si lo hay. Alternativa: corregirlos; se pierde el rastro de por qué existió la duplicación.
5. **Una prueba que impida volver a duplicar.** Recomendado: **no por ahora**; alcanza con el criterio de búsqueda y la revisión del PR. Alternativa: una prueba que recorra `src/` buscando otra lectura del reloj; es útil, pero es un mecanismo nuevo para un problema que hoy aparece una vez.

## Riesgos

- **Que el cambio de código rompa una pantalla silenciosamente.** Si alguna vista mapeara `clock-invalid` a un texto propio, el coach vería un aviso genérico. Hoy no lo hace ninguna (el mapa del contacto lo manda al aviso general), y la verificación lo confirma.
- **Que vuelva a duplicarse.** Es un refactor de una función de cuatro líneas: copiarla es más fácil que importarla. Se mitiga con la frase en el resumen y, si pasa otra vez, con la prueba de la decisión 5.
- **Mezclarlo con T-62.** Las dos tocan mensajes de fecha. Conviene integrar primero una y después la otra, no en paralelo, para que el diff sea legible.

## Preguntas para Gabriel

1. ¿Aprobás las 5 decisiones recomendadas, en especial la 2 (un solo mensaje, con texto nuevo)?
2. ¿T-62 primero o T-63 primero? Recomendación: **T-63 primero**, porque es más chica y deja un solo lugar donde T-62 cambia el texto.
