# Ficha de tarea — T-08: canales para crear y listar contactos

Estado: **integrada** (#11, 1 dic 2026) · CRM: CDESK-23 · Entrega 0 · Tamaño S (media sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (guarda datos)

## Objetivo

Que la interfaz pueda **crear** un contacto y **listar** los contactos a través de dos canales tipados, con la validación hecha en el proceso principal y errores claros en español. Este PR fija además el **contrato de canales y errores** que usarán todas las tareas siguientes (plan, «Contratos que se acuerdan antes»).

## Depende de

- T-07 (tabla `contacts` y `validateContactName`): **integrada en `main` antes de empezar.** Esta rama sale de `main` con T-07 adentro.
- Ninguna decisión pendiente la bloquea.
- Le sigue T-09 (pantalla). Toda tarea futura con canal copia el contrato que se fija aquí.

## Punto de entrada

- `src/shared/ipc.ts`: contrato. Agregar un canal aquí, luego en `src/main/index.ts` (`registerHandlers`) y en `src/preload/index.ts`.
- Consultas nuevas en `src/main/contacts/repository.ts` (crear y listar, con SQL parametrizado).
- Manejadores en `src/main/contacts/handlers.ts`, para que `index.ts` solo los registre.
- `Result` y `RuleError` ya existen en `src/shared/rules/result.ts`.
- Pruebas: `tests/contacts-repository.test.ts` y `tests/contacts-handlers.test.ts`, con base temporal y **sin Electron** (los manejadores son funciones normales que reciben `db` y la entrada).

## Alcance

Entra:
- Canal `contacts:create`: recibe `{ name: unknown }`, valida con `validateContactName`, inserta con etapa `lead` y `created_on` = fecha local de hoy (D20), devuelve el contacto creado.
- Canal `contacts:list`: devuelve todos los contactos ordenados por nombre (sin distinguir mayúsculas ni tildes, si SQLite lo permite sin librería; si no, por `id`). Solo lectura.
- Forma única de respuesta para todo canal: `Result<T>` (`{ ok: true, value }` o `{ ok: false, errors }`). Un error esperado (nombre vacío) es un `Result` con `ok: false`; un error inesperado (disco lleno) también se convierte en `Result` con un código genérico y un mensaje sin datos personales, nunca un `throw` que llegue crudo a la interfaz.
- Tipos `Contact` y `ContactStage` en `src/shared/` para que la interfaz y el proceso principal hablen lo mismo.
- «Hoy» sale de una sola función (`localToday()` en el proceso principal) que se pueda reemplazar en las pruebas.

No entra:
- Pantalla (T-09).
- Editar, borrar, buscar, mover de etapa o teléfono (T-11, T-13).
- Registro de errores en archivo (T-47). Por ahora un error inesperado se muestra con su mensaje genérico; no se escribe en consola ningún nombre.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea.

Caso normal
- Crear «Ana Pérez» devuelve `ok` con `id`, `name: 'Ana Pérez'`, `stage: 'lead'` y `created_on` de hoy.
- Listar después devuelve ese contacto; al reabrir la base sigue ahí.
- Listar con la base vacía devuelve `ok` con lista vacía, no un error.

Dato inválido o faltante
- Crear con nombre vacío, solo espacios, `null`, número u objeto sin `name`: `ok: false` con el error de `validateContactName`; no se inserta nada (se cuenta la tabla antes y después).
- Una entrada con campos extra (`stage: 'cliente'`, `id: 99`) los ignora: el contacto nace como `lead` con un `id` nuevo.

Servicio externo caído
- Base de solo lectura o disco lleno al crear: `ok: false` con un mensaje claro («No se pudo guardar el contacto…»), sin la ruta del archivo ni el nombre del contacto; la tabla no cambia.
- Error inesperado al listar: `ok: false` con mensaje genérico; la interfaz no recibe una excepción.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio, llamando a los manejadores sin Electron.
- Verificador independiente: otra sesión recibe la ficha y `ipc.ts`, y trata de guardar un contacto inválido o de forzar la etapa desde la entrada; también revisa que ninguna consulta concatene texto.
- Prueba manual mínima: desde la consola de DevTools en `npm run dev`, `await window.api.createContact({ name: 'Prueba' })` y `await window.api.listContacts()`.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia (sobre todo el contrato de errores).
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas, rama `feat/canales-contactos`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte si hay conceptos nuevos (`ipcMain.handle`, `contextBridge`, por qué se valida en el proceso principal aunque la interfaz también valide).

## Decisiones de diseño a confirmar antes de programar

1. **Contrato de errores:** recomendado `Result<T>` en todos los canales, reutilizando `src/shared/rules/result.ts`. Alternativa: lanzar excepciones y atraparlas en la interfaz; se descarta porque Electron serializa mal los errores y pierde el código.
2. **Dónde vive `Result`:** recomendado moverlo a `src/shared/result.ts` y reexportarlo desde `rules/index.ts`, porque ya no es solo de reglas. Si se prefiere no tocar T-16, se importa desde `rules/`.
3. **Nombres de canal:** `contacts:create` y `contacts:list`, con el formato `módulo:acción` que ya usa `system:status`.
4. **Orden de la lista:** recomendado por nombre. *Suposición: el plan no lo dice.*

## Riesgos

- Si T-11 o T-13 tocan `ipc.ts` al mismo tiempo, hay conflicto: el plan pide integrar una primero.
- Que la interfaz confíe en sus propias validaciones y el canal no valide: la prueba de «campos extra» lo cubre.
- `created_on` con `new Date().toISOString()` da la fecha UTC (en Costa Rica, después de las 6 p. m. sería mañana). Debe usar la fecha local.
