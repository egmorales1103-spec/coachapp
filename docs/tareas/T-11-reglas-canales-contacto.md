# Ficha de tarea — T-11: reglas y canales de contacto

Estado: **integrada (#16 y #20, 2 dic 2026); aprobada con: 8 a 15 dígitos tras «+», «00» se convierte en «+», duplicado con aviso y confirmación, 8 dígitos que empiezan con 506 son locales** · CRM: CDESK-26 · Entrega 1 · Tamaño M (una sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (regla de negocio y datos)

## Objetivo

Que el coach pueda **crear y editar** un contacto con nombre, teléfono y origen; que el teléfono se **normalice** según D22 (8 dígitos = +506, el resto con código de país); y que la app **avise si el teléfono ya existe** antes de crear otro (ficha, flujo «Registrar y seguir un contacto»).

## Depende de

- T-10 integrada (columnas `phone` y `origin`).
- D22 aprobada. La lista de orígenes la decide Gabriel en T-10.
- Contrato de canales y errores de T-08.
- Relación con T-22 (PR #4): `src/main/whatsapp/link.ts` ya valida teléfonos para el enlace. **Si T-22 está integrada**, la normalización se escribe una sola vez y ambos la usan; si no, se escribe aquí y T-32 la reutiliza.
- Le siguen T-56 y T-12 (pantallas) y T-32 (recordatorio).
- Estado al 2 dic 2026: T-10 integrada (PR #13); T-22 sin integrar (PR #4 en borrador), así que la normalización se escribe aquí.
- La lista de orígenes se copia en `src/shared/rules/contact.ts` sin editar la migración 002; una prueba verifica que ambas listas coincidan.

## Punto de entrada

- Regla pura nueva en `src/shared/rules/contact.ts` (ya tiene `validateContactName` de T-07): `normalizePhone`, `validateOrigin`, `validateContactInput`.
- Consultas en `src/main/contacts/repository.ts` y manejadores en `src/main/contacts/handlers.ts` (de T-08).
- Canales en `src/shared/ipc.ts` → `src/main/index.ts` → `src/preload/index.ts`.
- Pruebas: `tests/rules-contact.test.ts` y `tests/contacts-handlers.test.ts`.

## Alcance

Entra:
- `normalizePhone(input: unknown): Result<string | null>`: quita espacios, guiones y paréntesis; vacío = sin teléfono (`null`, se permite: «sin teléfono se guarda, pero sin WhatsApp»); 8 dígitos → `+506` + dígitos; con `+` y código de país → se guarda tal cual en formato `+` y dígitos; cualquier otra cosa → error claro.
- `contacts:create` ampliado: nombre, teléfono y origen opcionales. Si el teléfono normalizado ya existe en otro contacto, devuelve `ok: false` con código `duplicate-phone` y el `id` del existente, **sin guardar**. Si la entrada trae `confirmDuplicate: true`, guarda igual.
- `contacts:update`: edita nombre, teléfono y origen de un contacto existente, con las mismas validaciones y el mismo aviso de duplicado (excluyendo al propio contacto). La etapa **no** se edita por aquí (T-13).
- `contacts:get`: devuelve un contacto por `id`, para la pantalla de detalle.
- Mensajes en español sin repetir el teléfono ni el nombre.

No entra:
- Pantallas (T-12).
- Mover de etapa (T-13) y seguimientos (T-14).
- Buscar o filtrar contactos. *Suposición: no está en el plan del MVP.*
- Borrar contactos (T-48, D32).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea.

Caso normal
- `8888 8888`, `8888-8888` y `(8888) 8888` se guardan como `+50688888888`.
- `+1 555 123 4567` se guarda como `+15551234567`.
- Crear sin teléfono funciona; el contacto queda con `phone` vacío.
- Editar el nombre de un contacto mantiene su etapa, su historial y su fecha de creación.

Dato inválido o faltante
- Teléfono con letras, con 7 dígitos sin `+`, o con `+` y menos dígitos que el mínimo: error claro, no se guarda.
- Origen fuera de la lista: error.
- Editar un `id` que no existe: `ok: false` con «contacto no encontrado».
- Teléfono repetido: `duplicate-phone` sin guardar; con `confirmDuplicate: true`, guarda (el flujo dice «avisa», no «prohíbe»).

Servicio externo caído
- Base de solo lectura o disco lleno al crear o editar: `ok: false` con mensaje claro; el contacto queda como estaba.
- Crear dos veces seguidas el mismo contacto con el mismo teléfono: la segunda recibe el aviso de duplicado.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio y tabla de teléfonos (válidos e inválidos) en `tests/rules-contact.test.ts`.
- Verificador independiente: recibe la ficha, intenta colar teléfonos raros (espacios Unicode, `00506`, `+506 8888 888`, números muy largos) y saltarse el aviso de duplicado.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas, rama `feat/reglas-contacto`. Si crece, dividir: regla de teléfono con pruebas, y canales.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte si hay conceptos nuevos (normalización, confirmación en dos pasos).

## Decisiones de diseño (aprobadas por Gabriel el 2 dic 2026)

1. **Largo válido con código de país:** recomendado de 8 a 15 dígitos después del `+` (máximo del estándar E.164). *Suposición:* T-22 dejó esta misma pregunta abierta.
2. **Prefijo `00`:** recomendado aceptarlo y convertirlo en `+` (`00506…` → `+506…`). *Suposición:* pregunta abierta de T-22.
3. **Duplicado:** recomendado aviso con confirmación (`confirmDuplicate`), no prohibición, porque dos personas pueden compartir un teléfono familiar.
4. **¿Un número de 8 dígitos que empieza con `506`?** Se toma como local de 8 dígitos; solo con `+` se toma como código de país.

5. **Aprobado tras la verificación (2 dic 2026):**
   - Con `+506`, exactamente 8 dígitos después; los demás países siguen con 8 a 15.
   - `50688888888` (11 dígitos sin `+`) es error; el código de país solo se reconoce con `+` o `00`.
   - Código de país que empieza con 0: error (`phone-invalid-country-code`).
   - Separadores aceptados: blancos e invisibles (incluidos los de control), guiones Unicode, paréntesis y puntos. La barra se rechaza.
   - Largo máximo de la entrada antes de revisarla: teléfono y nombre, para que una entrada enorme no congele la app (encontrado por el verificador; afecta también a `validateContactName` de T-07).

6. **Tamaño de la parte 2 (2 dic 2026):** Gabriel acepta un PR de unas 500 líneas, porque el 60 % son pruebas de los criterios.

7. **Excepción al merge (2 dic 2026):** Gabriel autorizó integrar los PR #16 y #20 sin explicar antes el cambio; lo estudia después con el apunte `docs/apuntes/2026-12-02-T-11-reglas-canales-contacto.md`.

## Riesgos

- Dos normalizaciones distintas (aquí y en T-22) que no coincidan: el recordatorio fallaría con un teléfono que la app aceptó. Se resuelve usando una sola función.
- Cambiar la regla de normalización después deja teléfonos viejos en otro formato: se prueba bien ahora.
