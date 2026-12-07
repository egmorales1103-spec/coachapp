# Ficha de tarea — T-22: prueba corta de WhatsApp

Estado: **en curso (autorizada por el PM sin esperar aprobación)** · Entrega 1 · Tamaño S · Verificador independiente: **no** · Revisión humana: **sí** (Gabriel ejecuta los casos manuales)

## Objetivo

Saber, con una prueba descartable y no con suposiciones, qué pasa cuando `shell.openExternal` abre un enlace de WhatsApp con texto prellenado: con y sin internet, con y sin WhatsApp Desktop. El resultado dice qué debe detectar y avisar T-32. **No es una función de la app.**

## Depende de

- T-02: cumplida. Ninguna decisión pendiente la bloquea (usa D22 y D29, aprobadas).
- Le sigue T-32, que reutiliza `src/main/whatsapp/link.ts`.

## Punto de entrada

- `src/main/whatsapp/link.ts`: arma y valida el enlace (funciones puras).
- `scripts/t22-whatsapp.mjs`: script manual que llama a `shell.openExternal`.
- `docs/pruebas/T-22-whatsapp.md`: casos manuales y conclusión provisional.

## Alcance

Entra: función pura del enlace `https://wa.me/<número>?text=<texto>`, rechazo de todo enlace que no sea de WhatsApp, texto fijo de D29 con datos ficticios, script manual, tabla de casos, pruebas automáticas.

No entra: canales IPC, cambios en `ipc.ts`, `preload` o `main/index.ts`, botón en la interfaz, normalización final del teléfono (T-11), formato de dinero (T-16), migraciones, dependencias nuevas.

## Criterios de aceptación

Caso normal
- Un teléfono de 8 dígitos (+506) o con código de país y un texto producen un enlace `https://wa.me/<dígitos>?text=<texto codificado>`.
- El script abre el enlace con `shell.openExternal` y muestra si resolvió o lanzó error.

Dato inválido o faltante
- Teléfono vacío, de menos de 8 o más de 15 dígitos o con letras: no se arma enlace.
- Texto vacío: no se arma enlace.
- Tildes, ñ, saltos de línea y `& # % ?` quedan codificados y el texto se recupera idéntico.
- Un enlace que no sea `https://wa.me/<dígitos>` se rechaza (otro servidor, `http`, `file:`, usuario o puerto).

Servicio externo caído
- Sin internet y sin WhatsApp Desktop: se ejecuta a mano y el resultado real se anota en `docs/pruebas/T-22-whatsapp.md`. Hasta entonces la columna dice «pendiente (Gabriel)» y la conclusión es hipótesis.

## Verificación

- `npm run verificar` con la salida real en el PR.
- Pruebas automáticas en `tests/whatsapp-link.test.ts`.
- Manual: Gabriel corre los casos con `npx electron scripts/t22-whatsapp.mjs <caso>` y completa la tabla.

## Entrega

Rama `feat/prueba-whatsapp`, PR en borrador contra `main`. El merge lo hace Gabriel después de explicar el cambio. Apunte: `docs/apuntes/2026-11-26-T-22-prueba-whatsapp.md`.

## Preguntas abiertas

Reglas que ningún documento define. Se implementó lo mínimo y queda a decisión del PM:

1. **Longitud de un teléfono con código de país.** D22 dice «el resto lleva código de país», sin mínimo ni máximo. Se acepta de 9 a 15 dígitos (máximo de E.164). No se valida que el código de país exista.
2. **Prefijo `00`** (por ejemplo `00506...`). Hoy se acepta como un número más (de 13 dígitos) y WhatsApp lo rechazaría; no se convierte ni se quita el `00`.
3. **Redacción exacta del mensaje (D29).** El texto de `buildReminderText` es provisional. Faltan el saludo, la firma del coach, el formato del monto con moneda y el de la fecha.
4. **Otros enlaces de WhatsApp.** Solo se acepta `https://wa.me/...`. Se rechazan `api.whatsapp.com` y `whatsapp://`. ¿Se agregan?
5. **Largo máximo del texto.** No se limita; un enlace muy largo podría fallar en algunos navegadores. Con un texto fijo corto no debería ocurrir.
