# Ficha de tarea — T-07: migración 1, contacto mínimo

Estado: **integrada** (#7, 1 dic 2026) · CRM: CDESK-22 · Entrega 0 · Tamaño S (media sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (migración) · **Aprobación previa: sí** (CLAUDE.md: crear o correr migraciones)

## Objetivo

Crear la primera tabla real del negocio: un contacto con **nombre** y **etapa**, que nace como `lead`, y hacer que la regla «sin nombre no se guarda» la cumpla la propia base de datos, no solo la interfaz. Es la base de T-08 (canales) y T-09 (pantalla).

## Depende de

- T-05 (corredor de migraciones) y T-06 (copia previa con `VACUUM INTO`): **integradas en `main`** (PR #3 y #6).
- Ninguna decisión pendiente la bloquea. Las etapas salen de la ficha de arranque (sección 1 y D21).
- **Antes de programar, Gabriel aprueba el esquema** de la sección «Decisiones de diseño a confirmar». Sin esa aprobación no se crea ni se corre la migración.
- Le siguen T-08 y, en la Entrega 1, T-10 (migración 2).

## Punto de entrada

- `src/main/db/migrations/index.ts`: lista `MIGRATIONS`, hoy vacía. La migración 1 entra aquí con `version: 1`.
- `src/main/db/migrate.ts`: tipo `Migration`; **no se modifica**.
- Regla nueva en `src/shared/rules/contact.ts`, exportada desde `src/shared/rules/index.ts` (mismo estilo `Result` que T-16).
- Pruebas: `tests/db-migrate.test.ts` como modelo; las nuevas en `tests/migration-001-contacts.test.ts` y `tests/rules-contact.test.ts`.

## Alcance

Entra:
- Migración 1 en un archivo propio (`src/main/db/migrations/001-contacts.ts`) que crea la tabla `contacts`.
- Restricciones en la base: nombre obligatorio y no vacío después de quitar espacios; etapa solo de la lista cerrada.
- Regla pura `validateContactName(input: unknown): Result<string>`: quita espacios al inicio y al final, rechaza vacío, solo espacios, no texto y largo mayor al máximo. Mensajes en español y sin repetir el nombre (es dato personal).
- Prueba de que una base en versión 0 queda en versión 1 y de que la copia previa de T-06 **no** se genera en una base nueva.

No entra:
- Canales IPC, consultas de crear o listar (T-08) y pantalla (T-09).
- Teléfono, origen, historial de etapas y seguimientos (T-10, D22, D23).
- Mover de etapa (T-13).
- Datos de salud o notas libres (D18).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea.

Caso normal
- Base nueva: al abrir queda en `user_version = 1` con la tabla `contacts`.
- Un `INSERT` con nombre válido y sin etapa guarda la etapa `lead`.
- Abrir dos veces no repite la migración ni cambia el archivo.
- `validateContactName('  Ana  ')` devuelve `ok` con `'Ana'`.

Dato inválido o faltante
- `INSERT` con nombre `NULL`, `''` o solo espacios: la base lo rechaza (`SQLITE_CONSTRAINT`).
- `INSERT` con una etapa fuera de la lista: la base lo rechaza.
- `validateContactName` con `undefined`, `null`, número, `''`, `'   '` o texto de más del máximo: error con código y mensaje claro.

Servicio externo caído
- Disco lleno o archivo bloqueado durante la migración: se deshace todo, la base queda en versión 0 y el mensaje es el de T-05 (ya cubierto; se agrega una prueba con esta migración real).
- Base existente en versión 1 abierta por una app sin esta migración (simulado con lista vacía): se frena como «base más nueva» sin tocarla.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas para cada criterio, con bases temporales.
- Verificador independiente: otra sesión recibe solo esta ficha y el esquema, e intenta guardar un contacto sin nombre por la vía que encuentre (SQL directo, espacios, caracteres invisibles como `​`, etapa en mayúsculas).
- Prueba manual: `npm run dev` con la carpeta de desarrollo vacía; abrir la base con un visor de SQLite y ver `user_version = 1`.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas, rama `feat/migracion-1-contactos`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte si hay conceptos nuevos (`CHECK`, `DEFAULT`, por qué la regla vive también en la base).

## Decisiones de diseño a confirmar antes de programar

1. **Etapas en el `CHECK`:** recomendado incluir **las seis** desde ya (`lead`, `contactado`, `negociando`, `cliente`, `ex_cliente`, `perdido`). En SQLite cambiar un `CHECK` obliga a reconstruir la tabla; así T-13 no necesita otra migración. Alternativa: solo `lead` ahora.
2. **Fecha de creación:** recomendado agregar `created_on TEXT NOT NULL` (fecha local `AAAA-MM-DD`, D20) porque el dashboard cuenta «leads nuevos del mes» (D13, D23) y sin ella los contactos de hoy no se podrían contar después. *Suposición: no está escrito en el plan.* La fecha la pasa quien inserta (T-08), no `CURRENT_DATE` de SQLite, que usa UTC.
3. **Largo máximo del nombre:** recomendado 100 caracteres. *Suposición: no está en el plan ni en la ficha.*
4. **Nombres de columnas en inglés** (`id`, `name`, `stage`, `created_on`) y valores de etapa en español sin tildes, como pide la convención de código. Alternativa: valores en inglés y traducción en pantalla.
5. **Nombres repetidos:** se permiten. El aviso de duplicado es por teléfono y llega en T-11.

## Riesgos

- Es la primera migración que queda en archivos de prueba de desarrollo: una vez integrada **no se edita** (regla de `migrations/index.ts`). Si algo sale mal después, se corrige con la migración 2.
- `trim()` de SQLite no quita espacios Unicode; la regla pura sí debe hacerlo. El verificador lo prueba.
- Que T-08 inserte sin pasar por `validateContactName`: la base igual lo frena, pero el mensaje sería genérico.
