# Ficha de tarea — T-09: pantalla mínima para crear y listar contactos

Estado: **integrada** (#12, 1 dic 2026) · CRM: CDESK-24 · Entrega 0 · Tamaño S (media sesión) · Verificador independiente: **no** (solo usa canales verificados) · Revisión humana: **sí** (cierra la Entrega 0)

## Objetivo

Reemplazar la pantalla provisional del paso cero por una pantalla mínima donde el coach **escribe un nombre, lo guarda y lo ve en una lista**, y lo encuentra al reabrir la app. Con esta tarea se cierra la Entrega 0 y se hace su demo.

## Depende de

- T-08 (canales `contacts:create` y `contacts:list`): **integrada en `main` antes de empezar.**
- Ninguna decisión pendiente la bloquea.
- La base visual llega en T-55 y T-56. Aquí se usa HTML simple y accesible, sin estilos elaborados: T-56 los aplicará sobre esta pantalla.

## Punto de entrada

- `src/renderer/src/App.tsx`: hoy muestra el estado de SQLite. Pasa a mostrar la pantalla de contactos.
- Componente nuevo `src/renderer/src/contacts/ContactsScreen.tsx`.
- `window.api` (tipado por `AppApi` en `src/shared/ipc.ts`): única forma de hablar con el proceso principal.

## Alcance

Entra:
- Un formulario con un campo «Nombre» y un botón «Guardar». `Enter` también guarda.
- La lista de contactos debajo, con nombre y etapa en texto legible («Lead»).
- Al guardar con éxito: se limpia el campo, el contacto aparece en la lista y el foco vuelve al campo.
- Al fallar: se muestra el mensaje que devuelve el canal, cerca del campo, con `role="alert"`, y el texto escrito **no** se borra.
- Mientras guarda, el botón se desactiva para que un doble clic no cree dos contactos.
- Estado vacío: «Todavía no hay contactos. Escribí un nombre para empezar.»
- Error al listar: mensaje claro y un botón «Reintentar».
- El modo desarrollo se sigue indicando en algún lugar discreto.

No entra:
- Estilos finales, componentes base ni librerías de interfaz (T-55, T-56).
- Detalle, edición, teléfono, búsqueda o etapas (T-11, T-12, T-15).
- Pruebas de interfaz con una librería nueva (React Testing Library o similar): **no se agrega ninguna dependencia** sin aprobación. Ver decisión 1.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea.

Caso normal
- Escribir «Ana Pérez» y guardar: aparece en la lista como «Lead».
- Cerrar la app y abrirla: «Ana Pérez» sigue en la lista.
- Con la base vacía se ve el estado vacío, no un error.

Dato inválido o faltante
- Guardar con el campo vacío o solo espacios: se ve el mensaje del canal, no se agrega nada a la lista y no se borra lo escrito.
- Doble clic rápido en «Guardar»: se crea un solo contacto.

Servicio externo caído
- Base de solo lectura (simulada con la carpeta de desarrollo protegida): al guardar se ve el mensaje claro del canal; la app no se cierra ni queda en blanco.
- Si `listContacts` falla, se ve el mensaje y «Reintentar» vuelve a pedir la lista.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- **Demo de la Entrega 0** (manual, con `npm run dev`), con capturas en el PR: crear, ver la lista, cerrar, reabrir y encontrar el contacto; nombre vacío; doble clic.
- Criterio de cierre de la Entrega 0 (plan): «crear y listar probado en CI» lo cubren las pruebas de T-08; «sin nombre no se guarda» lo cubren T-07 y T-08; «una migración que falla se deshace y la copia previa se puede abrir», T-05 y T-06.

## Entrega

- Resumen del cambio y capturas de la demo.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas, rama `feat/pantalla-contactos`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte si hay conceptos nuevos (estado en React, desactivar mientras guarda).
- Al integrar: anotar en el plan la fecha de cierre de la Entrega 0 y comparar con el ritmo real (plan, «Entregas»).

## Decisiones de diseño a confirmar antes de programar

1. **Pruebas de la pantalla:** recomendado **sin** librería nueva en esta tarea: la lógica que se pueda probar (texto de etapa, decidir qué mensaje mostrar) va en funciones puras con prueba en Vitest, y el resto se prueba a mano en la demo. Alternativa: agregar `@testing-library/react` y `jsdom`, que requiere aprobación (CLAUDE.md, dependencias nuevas).
2. **Dónde queda el estado de SQLite:** recomendado sacarlo de la pantalla principal y dejar solo la marca de modo desarrollo. *Suposición: nadie lo usa fuera de la prueba del paso cero.*

## Riesgos

- Hacer estilos ahora y rehacerlos en T-56: se evita dejando HTML simple.
- Que la lista se recargue antes de que termine de guardar y no muestre el nuevo contacto: se recarga al recibir el `ok`.
