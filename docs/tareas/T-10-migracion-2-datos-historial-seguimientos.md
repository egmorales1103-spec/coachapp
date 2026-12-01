# Ficha de tarea — T-10: migración 2, datos del contacto, historial de etapas y seguimientos

Estado: **aprobada (1 dic 2026): orígenes con TikTok, «otro» sin texto, sin notas en el contacto, nota de 200 caracteres, RESTRICT, sin historial inicial** · CRM: CDESK-25 · Entrega 1 · Tamaño S (media sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (migración) · **Aprobación previa: sí** (crear o correr migraciones)

## Objetivo

Agregar a la base lo que el contacto necesita para la Entrega 1: **teléfono y origen** (D22), el **historial de cambios de etapa** (D10, D21) y los **seguimientos** (D23). Solo esquema y restricciones; las reglas y canales llegan en T-11, T-13 y T-14.

## Depende de

- T-09 integrada (cierre de la Entrega 0) y, por lo tanto, T-07 con la migración 1.
- D22 y D23: aprobadas.
- **Antes de programar, Gabriel aprueba el esquema y la lista de orígenes** (decisiones abajo).
- Las migraciones van de a una: ninguna otra migración en curso mientras tanto.
- Le siguen T-11, T-13 y T-14 (que pueden ir en paralelo entre sí, de a dos) y después T-17.

## Punto de entrada

- `src/main/db/migrations/index.ts`: agregar la migración con `version: 2`, en `src/main/db/migrations/002-contact-details.ts`.
- La migración 1 (`001-contacts.ts`) **no se edita**.
- Pruebas: `tests/migration-002-contact-details.test.ts`, con una base en versión 1 que ya tenga contactos.

## Alcance

Entra:
- En `contacts`: `phone` (texto, opcional, ya normalizado; la normalización es T-11) y `origin` (opcional, de la lista cerrada con «otro»).
- Tabla `contact_stage_changes`: contacto, etapa anterior, etapa nueva, fecha (`AAAA-MM-DD`). Solo se agregan filas; nada se borra (D11 por analogía, D10 «se conserva el historial»).
- Tabla `follow_ups`: contacto, fecha opcional, nota corta, fecha en que se hizo (vacía mientras está pendiente).
- «Uno próximo a la vez» (D23) garantizado por la base: índice único parcial sobre `follow_ups(contact_id) WHERE done_on IS NULL`.
- Claves foráneas a `contacts` y `CHECK` de etapas iguales a los de la migración 1.
- Prueba de que los contactos existentes sobreviven a la migración y de que la copia previa de T-06 se genera (es la primera migración sobre una base con datos).

No entra:
- Normalizar o validar teléfonos y aviso de duplicado (T-11).
- Mover de etapa (T-13) y registrar seguimientos (T-14).
- Notas libres del contacto: D22 dice «ningún dato más». Ver decisión 3.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea.

Caso normal
- Base en versión 1 con contactos queda en versión 2; los contactos siguen con su nombre, etapa y fecha, con `phone` y `origin` vacíos.
- Se genera la copia previa (T-06) antes de migrar, con la versión 1.
- Se puede insertar un cambio de etapa y un seguimiento pendiente para un contacto.

Dato inválido o faltante
- Un segundo seguimiento pendiente para el mismo contacto: la base lo rechaza.
- Un `origin` fuera de la lista: rechazado. Una etapa inválida en el historial: rechazada.
- Un seguimiento o cambio de etapa de un contacto que no existe: rechazado por la clave foránea.
- Nota de seguimiento más larga que el máximo: rechazada por la base.

Servicio externo caído
- Falla a la mitad (simulada): la base queda en versión 1 con sus contactos intactos y la copia previa abre con los mismos datos.
- Disco lleno al copiar: no se migra (T-06 ya lo garantiza; se prueba con esta migración real).

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio.
- Verificador independiente: recibe la ficha y el esquema, intenta crear dos seguimientos pendientes, borrar un contacto con historial y meter un origen inválido.
- Prueba manual: `npm run dev` sobre la base de desarrollo de la Entrega 0; ver la copia previa y `user_version = 2`.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas, rama `feat/migracion-2-contactos`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte si hay conceptos nuevos (índice único parcial, `ALTER TABLE ADD COLUMN`, claves foráneas).

## Decisiones de diseño a confirmar antes de programar

1. **Lista de orígenes (D22, «lista corta y fija con otro»):** la ficha no la nombra. *Suposición para discutir:* Instagram, Facebook, WhatsApp, Referido, Gimnasio, Otro. **Decide Gabriel.**
2. **¿«Otro» lleva texto libre?** Recomendado **no**: D22 dice «ningún dato más». Alternativa: un campo corto para el detalle.
3. **Notas del contacto:** T-12 menciona «si hay notas, advertir sobre datos de salud», pero D22 dice «ningún dato más». Recomendado **sin** nota en el contacto; la única nota es la del seguimiento (D23). **Decide Gabriel.**
4. **Largo de la nota del seguimiento:** recomendado 200 caracteres. *Suposición.*
5. **Borrado de contactos:** recomendado `ON DELETE RESTRICT` en las claves foráneas: no se borra un contacto con historial. Borrar datos de una persona es T-48 (D32).
6. **Historial inicial:** recomendado **no** crear filas de historial para los contactos existentes; su etapa inicial es `lead` y su fecha es `created_on`.

## Riesgos

- `ALTER TABLE` en SQLite no agrega `CHECK` a columnas nuevas de forma retroactiva sobre filas existentes: como las columnas nuevas nacen vacías, no hay problema, pero el verificador lo confirma.
- Elegir mal la lista de orígenes obliga a otra migración (cambiar un `CHECK` reconstruye la tabla). Por eso decide Gabriel antes.
