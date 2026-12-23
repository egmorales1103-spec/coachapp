# Ficha de tarea — T-58: arrastrar tarjetas en el pipeline para mover de etapa

Estado: **propuesta, pendiente de aprobación de Gabriel** · CRM: CD-T-58 en `docs/plan_crm.json` (se actualiza al aprobar) · Entrega 2 · Tamaño S · Verificador independiente: **no** (plan, sección «Tareas»: pantalla sobre un canal ya verificado) · Revisión humana: **sí** (toca cambios de etapa, que son regla de negocio) · Aprobación previa: no

Nace del pedido de Gabriel al aprobar T-15 (3 dic 2026). No crea migraciones, no agrega dependencias (decisión 1) y no cambia ninguna regla: usa tal cual la de T-13.

## Objetivo

Hoy, para mover a alguien de etapa, el coach abre su tarjeta, baja a la sección «Etapa» y elige el botón. En el tablero del pipeline se ve todo, pero no se puede mover nada. Con esta tarea, arrastrar una tarjeta de una columna a otra hace el mismo cambio de etapa que el botón, con la misma regla y la misma confirmación de «perdido».

**Qué no resuelve:** no agrega etapas, no reordena las tarjetas dentro de una columna y no convierte a cliente (eso sigue siendo el formulario de conversión de T-20c, porque exige plan y membresía).

## Depende de

- T-15 integrada (el tablero y sus columnas).
- Canal `contacts:changeStage` (T-13), ya verificado, con `canChangeStage` y `allowedNextStages` de `src/shared/rules/stage.ts`.
- No depende de ninguna decisión pendiente.

## Punto de entrada

- `src/renderer/src/pipeline/PipelineScreen.tsx`: la lista `styles.cards` y el botón de cada tarjeta.
- `src/renderer/src/pipeline/pipeline-view.ts`: funciones puras nuevas (qué columnas aceptan una tarjeta, qué texto describe el destino y qué pasa al soltar en una que no la acepta).
- `src/renderer/src/contacts/stage-view.ts`: se reutilizan `stageActionsFor`, `loseConfirmationText`, `LOSE_CONFIRM_LABEL`, `stageMovedMessage` y `stageChangeFailure`. No se copian.
- `src/renderer/src/pipeline/PipelineScreen.module.css`: estados de arrastre.
- Pruebas: `tests/pipeline-view.test.ts` (funciones puras nuevas) y prueba manual con Playwright.

## Alcance

Entra:
1. **Arrastrar y soltar** una tarjeta de una columna a otra, con la API de arrastre del navegador (decisión 1).
2. **Qué columna acepta la tarjeta**, calculado con `allowedNextStages(from, 'manual')`. Las demás se marcan como destino no válido mientras dura el arrastre; «cliente» siempre es destino no válido y, al soltar, explica que hay que convertirlo (decisión 2).
3. **Alternativa con teclado** en cada tarjeta, para quien no puede arrastrar: un menú de «Mover a…» con las mismas etapas permitidas, accesible con Tab y Enter (decisión 3). Es la ruta obligatoria de accesibilidad, no un extra.
4. **Confirmación de «perdido»**, con el mismo texto de `loseConfirmationText`, antes de llamar al canal. Soltar en «Perdido» no mueve a nadie por sí solo.
5. **Reingreso** desde «perdido» o «ex cliente»: solo «contactado» y «negociando» aceptan la tarjeta, y el aviso dice «Reingresar como…», como el botón.
6. **Aviso del resultado** con el mensaje del canal y recarga del tablero, igual que hoy hace la sección «Etapa».

No entra:
- Convertir a cliente arrastrando (decisión 2).
- Pasar a ex cliente arrastrando: solo se llega cerrando la última membresía (D8, T-29).
- Mover varias tarjetas a la vez, reordenarlas dentro de la columna o guardar un orden propio.
- Arrastrar en las columnas colapsadas sin expandirlas antes.
- Una librería de arrastre (decisión 1).
- Cambiar `src/shared/rules/stage.ts` o el canal.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- La regla sigue viviendo en el proceso principal: la pantalla no decide qué cambio es válido, solo qué ofrece; si igual llega un cambio prohibido, el canal lo rechaza y la pantalla muestra su mensaje.

Caso normal
- Arrastrar un lead a «Contactado» lo mueve, el tablero queda con la tarjeta en la columna nueva y el aviso dice «Ahora está en contactado».
- Arrastrar de «negociando» a «lead» (retroceder) funciona, como permite D21.
- Arrastrar a «Perdido» abre la confirmación; al confirmar se mueve, al cancelar no cambia nada.
- Arrastrar un perdido a «Contactado» lo reingresa y conserva su historial.
- El mismo movimiento hecho con el menú de teclado da el mismo resultado.
- Después de mover, el foco queda en la tarjeta movida o en el título, nunca perdido en el cuerpo de la página.

Dato inválido o faltante
- Soltar en la columna de origen: no llama al canal y no muestra error.
- Soltar en «Cliente»: no mueve y explica que hay que convertirlo con su plan y su membresía.
- Soltar en «Ex cliente» desde cualquier etapa: no mueve y explica que se llega al cerrar la última membresía.
- Soltar fuera de toda columna, o sobre el encabezado del tablero: la tarjeta vuelve a su lugar sin avisos de error.
- Soltar la misma tarjeta dos veces seguidas (doble suelta): se llama al canal una sola vez; si igual llegan dos, la segunda muestra `stage-unchanged` y el tablero queda bien.
- Contacto borrado o inexistente (`contact-not-found`): el tablero se recarga solo, como hoy.

Servicio externo caído
- Archivo bloqueado por otro programa o disco lleno al guardar: la tarjeta vuelve a su columna original, el mensaje del canal se muestra y nada queda movido «solo en la pantalla».
- Si la llamada no responde, la tarjeta no queda pegada al cursor ni el tablero bloqueado.
- Sin internet: igual, el pipeline no usa red.

## Verificación

- `npm run verificar` con la salida real.
- Pruebas de las funciones puras nuevas en `tests/pipeline-view.test.ts`: para cada etapa de origen, qué columnas aceptan y qué mensaje sale al soltar en una que no.
- Prueba manual con Playwright: arrastrar entre columnas, soltar en una no válida, confirmar y cancelar «perdido», y recorrer el menú de teclado solo con el teclado.
- Prueba manual de Gabriel con el conjunto ficticio: mover tres contactos y comprobar que el detalle de cada uno muestra la etapa nueva.
- Sin verificador independiente (plan): el canal que guarda ya se verificó en T-13.

## Entrega

- Rama `feat/arrastrar-tarjetas-pipeline`, PR de menos de 400 líneas sin contar pruebas.
- Resumen con el cambio, los archivos tocados y la salida real de los comandos.
- Antes del merge, Gabriel explica por qué la regla no se duplica en la pantalla. Apunte si el arrastre resulta un concepto nuevo.
- Al cerrar: T-58 en el plan y en el CRM. Obliga a generar un candidato nuevo (ver T-52).

## Decisiones de diseño (pendientes de aprobación)

1. **Sin librería de arrastre.** Recomendado: **la API del navegador** (`draggable`, `dragstart`, `dragover`, `drop`). Es suficiente para mover una tarjeta entre cinco columnas y no suma una dependencia que haya que aprobar y mantener. Alternativa: una librería de arrastre accesible; da mejor teclado y animaciones, pero **es una dependencia nueva y necesita aprobación aparte** (CLAUDE.md), y hoy pesa más de lo que resuelve.
2. **Qué pasa al soltar en «Cliente» y «Ex cliente».** Recomendado: **marcarlas como destino no válido y, si se suelta igual, explicar por qué**, con el mensaje que ya da el canal (`stage-requires-conversion`, `stage-requires-membership-closed`). Alternativa a: abrir el formulario de conversión al soltar; es cómodo, pero mezcla un movimiento de una tarjeta con una operación que guarda dinero y pide confirmación propia. Alternativa b: no marcar nada y dejar que el canal rechace; el coach probaría y fallaría sin entender.
3. **Alternativa con teclado.** Recomendado: **un menú «Mover a…» en la tarjeta**, con las mismas etapas que `stageActionsFor`. Alternativa: mover con flechas tras «tomar» la tarjeta con Enter; es el patrón de arrastre accesible, pero hay que explicarlo en pantalla y cuesta más probarlo.
4. **Qué se ve mientras se arrastra.** Recomendado: **la columna destino resaltada y las no válidas atenuadas**, sin animación de reordenamiento. Alternativa: mostrar un hueco donde caería la tarjeta; hoy el orden lo decide `compareCards`, así que el hueco mentiría.
5. **Actualizar el tablero.** Recomendado: **volver a pedir la lista al canal después de mover**, como hace hoy la sección «Etapa». Alternativa: mover la tarjeta en la pantalla y no recargar; se vería más rápido, pero el orden por seguimiento quedaría desactualizado.

## Riesgos

- **Mover sin querer.** Un arrastre corto accidental podría cambiar una etapa. Se pide un umbral de distancia y, para «perdido», la confirmación ya existe.
- **Que la regla se duplique.** Si la pantalla decidiera por su cuenta qué es válido, con el tiempo diría algo distinto del canal. Por eso las columnas válidas salen de `allowedNextStages`.
- **Accesibilidad.** Un tablero que solo se usa con el mouse deja fuera el teclado. Por eso el menú de la decisión 3 entra en la misma tarea, no después.
- **Tocar `PipelineScreen.tsx`, que ya es grande.** Si el PR pasa de 400 líneas, se parte en dos: funciones puras más menú de teclado, y arrastre.

## Preguntas para Gabriel

1. ¿Aprobás las 5 decisiones recomendadas, en especial la 1 (sin librería) y la 2 (soltar en «Cliente» no convierte)?
2. ¿Preferís que T-58 entre antes del próximo candidato (y se pruebe en T-52) o después de cerrar la entrega, como propuso la ficha de T-49?
