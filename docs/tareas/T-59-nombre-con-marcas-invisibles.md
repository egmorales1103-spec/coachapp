# Ficha de tarea — T-59: rechazar como vacío el nombre formado solo por marcas invisibles

Estado: **propuesta, pendiente de aprobación de Gabriel** · CRM: CD-T-59 en `docs/plan_crm.json` (se actualiza al aprobar) · Entrega 1 · Tamaño S · Verificador independiente: **sí** (plan: regla que guarda datos) · Revisión humana: **sí** (regla de negocio) · Aprobación previa: no, salvo que se apruebe la pregunta 1 (migración) · Depende de: T-11

Nace del hallazgo del verificador de T-18 (4 dic 2026): el nombre del plan ya rechaza este caso (decisión 9 de T-18), el del contacto no. No agrega dependencias. **Tal como está escrita no crea migraciones**; la pregunta 1 propone una, y queda para Gabriel.

## Objetivo

Hoy se puede guardar un contacto cuyo nombre es solo `U+034F` (combinador invisible), un selector de variación (`U+FE00` a `U+FE0F`) o varias de esas marcas juntas. La lista queda con una fila que parece vacía, no se puede buscar y el coach no sabe a quién corresponde. La regla «sin nombre no se guarda» (ficha, sección 3) se rompe sin que nada avise. Con esta tarea, un nombre sin ningún carácter visible se rechaza como vacío, igual que el del plan.

**Qué no resuelve:** no juzga si un nombre tiene sentido. «.» o «x» siguen siendo nombres válidos, y está bien: el coach puede anotar lo que quiera mientras se vea.

## Por qué pasa

- `validateContactName` (`src/shared/rules/contact.ts`) recorta los bordes con `BORDER_BLANKS`, que cubre `\p{White_Space}`, `\p{Cf}`, `\p{Cc}` y una lista de espacios raros. `U+034F` y los selectores de variación son **marcas** (`\p{M}`), así que no entran en esa lista y sobreviven al recorte.
- `validatePlanName` sí los descarta, porque mide el vacío con `planNameKey`, que normaliza en NFKD y borra `\p{M}`.
- La restricción de la base (`migrations/001-contacts.ts`) recorta una lista fija de puntos de código que tampoco incluye el 847 (`U+034F`) ni el rango `U+FE00`–`U+FE0F`: la base acepta el dato igual.
- La misma puerta está abierta en la nota del seguimiento (`validateFollowUpNote`) y en el motivo de anulación (`validateVoidReason`), que usan el mismo `trimBorderBlanks` (decisión 4).

## Punto de entrada

- `src/shared/rules/contact.ts`: `trimBorderBlanks`, `BORDER_BLANKS` y `validateContactName`.
- `src/shared/rules/plan.ts`: `planNameKey`, de donde sale la idea; se reutiliza, no se copia.
- `src/shared/rules/follow-up.ts` y `src/shared/rules/void-reason.ts`, si se aprueba la decisión 4.
- Pruebas: `tests/rules-contact.test.ts`, `tests/contacts-handlers.test.ts` y, si entra la decisión 4, `tests/rules-follow-up.test.ts` y `tests/void-reason-rules.test.ts`.

## Alcance

Entra:
1. **Una función compartida que diga si un texto tiene algo visible**, en `src/shared/rules/contact.ts`, que borra marcas (`\p{M}`), formato (`\p{Cf}`), control (`\p{Cc}`), espacios de cualquier clase y los espacios raros ya listados (Braille en blanco, Hangul de relleno). Si no queda nada, el texto cuenta como vacío.
2. **`validateContactName` la usa** para decidir el vacío, y sigue devolviendo `name-empty` con el mismo mensaje (decisión 2).
3. **`validatePlanName` mide el vacío con la misma función**, para que las dos reglas no se separen con el tiempo (decisión 3). El resto de `planNameKey` (minúsculas, tildes, duplicados) no cambia.
4. **La nota del seguimiento y el motivo de anulación** usan la misma función (decisión 4).
5. **Qué se guarda:** el nombre se guarda como lo escribió el coach, recortado en los bordes y normalizado en NFC, como ya hace el plan. No se le borran marcas de adentro cuando hay algo visible: «José͏ Pérez» se guarda con su marca, porque el nombre existe (decisión 5).

No entra:
- Cambiar la restricción de la base de datos (pregunta 1: sería una migración).
- Tocar los contactos ya guardados (pregunta 2: sería cambiar datos).
- El teléfono: `normalizePhone` no acepta estas marcas, así que un teléfono así ya se rechaza con `phone-invalid-characters`. No hay dato malo guardado.
- La contraseña: ya rechaza controles e invisibles con su propia regla (T-43).
- Cambiar el límite de 100 caracteres ni la cuenta de caracteres.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Ningún nombre aparece en logs ni en errores técnicos.

Caso normal
- Un nombre normal, con tildes, eñes, emoji o un nombre con marcas combinantes reales («José», «Ñoño», «अमित»), se sigue guardando igual que hoy, y los caracteres no cambian al guardarse.
- Un nombre con una marca invisible en medio y letras alrededor se guarda tal cual.
- Editar un contacto con un nombre válido sigue funcionando.

Dato inválido o faltante
- Nombre formado solo por `U+034F`, por `U+FE0F`, por varios selectores de variación, o por una mezcla de esas marcas con espacios: `name-empty`, con «Escribí el nombre del contacto.», al crear y al editar.
- Lo mismo con las marcas ya cubiertas hoy (espacios, `U+200B`, Braille en blanco): no cambia el resultado.
- Un nombre de solo marcas que llega directo al canal, sin pasar por la pantalla: también se rechaza, en el proceso principal.
- El nombre de un plan con solo marcas invisibles sigue dando `plan-name-empty` (no se rompe T-18).
- Si entra la decisión 4: nota del seguimiento y motivo de anulación con solo marcas invisibles dan `follow-up-note-empty` y `reason-invalid`.

Servicio externo caído
- Archivo bloqueado o disco lleno: la validación corre antes de tocar la base, así que el mensaje es el del guardado y no se guarda nada a medias.
- Sin internet: igual; no interviene la red.

## Verificación

- `npm run verificar` con la salida real.
- Pruebas con una tabla de entradas: cada marca sola, repetida, mezclada con espacios, y los casos válidos que **no** deben romperse (emoji con selector de variación detrás de una letra, escrituras con marcas combinantes).
- Verificador independiente con solo la ficha: busca otra marca que siga pasando (modificadores de tono de piel, `U+1160`, caracteres de etiqueta `U+E0000`, marcas de dirección) y comprueba que la base y el canal responden lo mismo que la regla.
- Una prueba comprueba que el nombre del contacto y el del plan dan el mismo veredicto para la misma entrada.

## Entrega

- Rama `fix/nombre-con-marcas-invisibles`, PR chico.
- Resumen con el cambio, los archivos tocados y la salida real de los comandos.
- Antes del merge, Gabriel explica qué son las categorías Unicode usadas. Apunte corto si los conceptos son nuevos.
- Al cerrar: T-59 en el plan y en el CRM. Obliga a generar un candidato nuevo (ver T-52).

## Decisiones de diseño (pendientes de aprobación)

1. **Una sola función compartida, en `contact.ts`.** Recomendado: **sí**, porque `plan.ts`, `follow-up.ts`, `void-reason.ts` y `payment.ts` ya importan de ahí. Alternativa: un archivo nuevo `src/shared/rules/text.ts`; más limpio conceptualmente, pero mueve código que hoy está probado y agranda el PR.
2. **Código y mensaje.** Recomendado: **los de hoy, `name-empty` y «Escribí el nombre del contacto.»**. Para el coach es el mismo problema: no escribió un nombre. Alternativa: un código nuevo, `name-invisible-only`, con un mensaje que explique las marcas; informa más, pero nombra algo que el coach no ve ni entiende, y obliga a tocar las pantallas.
3. **Que el plan use la misma función.** Recomendado: **sí**. Hoy las dos reglas responden distinto a la misma entrada y nada lo impide. Alternativa: dejar `planNameKey` como está; el riesgo es que vuelvan a separarse.
4. **Incluir la nota del seguimiento y el motivo de anulación.** Recomendado: **sí**, en el mismo PR: es la misma función y el mismo error, y una nota o un motivo invisible deja un registro inútil (el motivo, además, es lo único que explica por qué se anuló dinero). Alternativa: solo el nombre, como dice el plan, y otra tarea para el resto; son dos PR y dos verificaciones para una línea de código.
5. **No borrar las marcas de adentro.** Recomendado: **guardar el nombre como se escribió** (recortado y en NFC) cuando hay algo visible. Alternativa: limpiarlo siempre; cambiaría nombres legítimos de otras escrituras y la app estaría «corrigiendo» lo que el coach escribió.

## Riesgos

- **Rechazar un nombre válido.** Hay escrituras donde las marcas combinantes son el nombre. Se mitiga exigiendo que **nada** quede visible para rechazar, con pruebas de casos legítimos.
- **Que la base siga aceptando lo que la regla rechaza.** Mientras no se toque el `CHECK` (pregunta 1), la única defensa está en el proceso principal. Es suficiente porque nadie escribe en la base por fuera de la app, y queda anotado como límite conocido.
- **Nuevas puertas en versiones futuras de Unicode.** La lista se basa en categorías, no en caracteres sueltos, justamente para envejecer mejor.

## Preguntas para Gabriel

1. **¿Ajustamos también la restricción de la base?** Hoy `contacts.name` recorta una lista fija de puntos de código sin `U+034F` ni los selectores de variación. Igualarla exige **una migración** y por eso no se decide aquí. Lo que haría falta saber: ¿querés la migración ahora, junto con esta tarea, o se deja anotado como límite conocido hasta la próxima migración real?
2. **¿Qué se hace con los contactos ya guardados con un nombre así, si aparece alguno?** Cambiarlos sería tocar datos, así que tampoco se decide aquí. Opciones: dejarlos y que el coach los edite cuando los vea; o una tarea aparte que los liste para revisarlos a mano. En el conjunto ficticio no hay ninguno.
3. ¿Aprobás las 5 decisiones recomendadas, en especial la 4 (incluir la nota y el motivo)?
