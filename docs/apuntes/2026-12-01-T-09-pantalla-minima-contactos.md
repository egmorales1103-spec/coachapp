# Apuntes — T-09: pantalla mínima para crear y listar contactos

Fecha: 2026-12-01 · rama `feat/pantalla-contactos` · commit `417b471` · ficha en [docs/tareas/T-09-pantalla-minima-contactos.md](../tareas/T-09-pantalla-minima-contactos.md)

Aquí solo va lo nuevo. Los canales `contacts:create` y `contacts:list`, `Result<T>` y por qué se valida en el proceso principal están en [T-08](2026-12-01-t08-canales-contactos.md). El puente `window.api` y `contextIsolation`, en [T-02](2026-11-24-T-02-pr1-paso-cero.md).

## 1. Qué se construyó

- La primera pantalla real: el coach escribe un nombre, lo guarda y lo ve en una lista con su etapa («Lead»).
- La lista sale de la base, así que al cerrar y reabrir la app el contacto sigue ahí.
- La pantalla es HTML simple, sin estilos. T-55 y T-56 pondrán la base visual encima.

## 2. El flujo: guardar un contacto, paso a paso

1. Al abrir la app, `App` muestra el título y `ContactsScreen`. Esta, nada más aparecer, pide la lista con `window.api.listContacts()`.
2. Mientras llega la respuesta, `contacts` vale `null` y no se muestra ni la lista ni el estado vacío. Con respuesta `ok` y lista vacía se ve «Todavía no hay contactos. Escribí un nombre para empezar.».
3. El coach escribe en el campo «Nombre». Cada tecla actualiza el estado `name`.
4. Pulsa «Guardar» o `Enter`. Ambos disparan el envío del formulario (`onSubmit`).
5. `handleSubmit` evita que el navegador recargue la página, mira si ya hay un guardado en curso y, si no, marca que empezó uno. El botón se desactiva y se borra el error anterior.
6. Llama a `window.api.createContact({ name })` y espera.
7. Si la respuesta es `ok`: se limpia el campo, se vuelve a pedir la lista, y el foco vuelve al campo para escribir el siguiente.
8. Si es `ok: false`: se muestra `errors[0].message` en un párrafo con `role="alert"` y el texto escrito se conserva.
9. Si la llamada misma lanza una excepción (algo que no esperábamos), se muestra un mensaje genérico en español.
10. Pase lo que pase, el bloque `finally` marca que terminó el guardado y reactiva el botón.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/renderer/src/contacts/ContactsScreen.tsx` | La pantalla: formulario, lista, estado vacío, error de guardado y error de lista con «Reintentar». |
| `src/renderer/src/contacts/contacts-view.ts` | Funciones puras sin React: `stageLabel` (etapa a texto legible), `failureMessage` (qué mensaje mostrar) y los textos fijos. |
| `src/renderer/src/App.tsx` | Deja de mostrar el estado de SQLite. Solo conserva la marca «Modo desarrollo» y monta `ContactsScreen`. |
| `tests/contacts-view.test.ts` | Cinco pruebas de las funciones puras. |

## 4. Conceptos nuevos

**Estado en React (`useState`).** Una pantalla de React es una función que dibuja lo que hay en ese momento. Los datos que cambian (el texto escrito, la lista, el error) se guardan con `useState`. Cuando se llama a la función que lo cambia (`setName`, `setContacts`), React vuelve a ejecutar la función de la pantalla y dibuja de nuevo con el valor nuevo. No se modifica el HTML a mano: se cambia el estado y el HTML se ajusta.

**Campo controlado.** El `<input>` tiene `value={name}` y un `onChange` que actualiza `name`. El texto que se ve siempre es el del estado. Por eso «no borrar lo escrito al fallar» es gratis: simplemente no llamamos a `setName('')`. Y limpiar el campo al guardar es `setName('')`.

**`useEffect`.** Sirve para hacer algo *después* de dibujar, como pedir datos. Con la lista de dependencias `[loadContacts]` se ejecuta una vez al aparecer la pantalla. `loadContacts` está envuelta en `useCallback` para que sea siempre la misma función; si no, React la vería como «nueva» en cada dibujo y volvería a ejecutar el efecto sin parar.

**`async`/`await` y `try`/`catch`/`finally`.** Hablar con el proceso principal tarda, así que `window.api.*` devuelve una promesa. `await` espera el resultado sin congelar la pantalla. El `finally` se ejecuta siempre, haya éxito, error o excepción, y por eso es el lugar correcto para reactivar el botón: si lo hiciéramos solo al final del camino feliz, un fallo dejaría el botón desactivado para siempre.

**Desactivar el botón no basta: `useRef`.** `setIsSaving(true)` no cambia `isSaving` en el acto; React aplica el cambio en el siguiente dibujo. Dos clics muy rápidos pueden entrar al manejador antes de ese dibujo, y los dos verían `isSaving` en `false`. Un `ref` (`isSavingRef`) guarda un valor que sí cambia al instante y no provoca nuevo dibujo. Por eso el manejador revisa primero el `ref` y deja el estado (`isSaving`) solo para el aspecto del botón. Sin el `ref` seguiría siendo posible crear dos contactos con un doble clic.

**`role="alert"` y `aria-describedby`.** Un lector de pantalla no se entera de que apareció un mensaje nuevo si no se lo avisamos. `role="alert"` hace que lo anuncie en cuanto aparece. `aria-describedby` y `aria-invalid` ligan el campo con su mensaje de error. No cuestan nada y la ficha pedía accesibilidad.

**Funciones puras fuera del componente.** `stageLabel` y `failureMessage` no usan React ni `window`: dado lo mismo, devuelven lo mismo. Eso las hace fáciles de probar con Vitest sin librería de interfaz ni navegador simulado. Es la decisión 1 de la ficha: no agregar `@testing-library/react` ni `jsdom` (dependencias nuevas que requieren aprobación).

**`Record<ContactStage, string>`.** El mapa de etapas a texto está tipado con todas las etapas como clave. Si mañana se agrega una etapa a `CONTACT_STAGES` y se olvida su texto, TypeScript marca error al compilar, no el coach al ver una etiqueta vacía.

## 5. Por qué así y no de otra forma

- **Recargar la lista al recibir `ok` y no agregar el contacto a mano:** la lista siempre refleja lo que realmente está en la base (con el orden que decide el proceso principal) y no hay dos fuentes de verdad. Cuesta una consulta más, irrelevante para el volumen de un coach.
- **El mensaje viene del canal:** la pantalla no repite las reglas del nombre. Si cambia la regla (T-11), cambia en un solo lugar.
- **Mensajes de respaldo en la pantalla:** solo para lo que no pasó por el canal (la llamada lanzó una excepción, o la respuesta falló sin errores). Son genéricos a propósito, igual que en T-08.
- **HTML sin estilos:** T-56 aplica la base visual sobre esta pantalla; estilizar ahora sería rehacerlo.
- **Quitar el estado de SQLite de la pantalla:** nadie lo usaba fuera de la prueba del paso cero (decisión 2). El canal `system:status` sigue existiendo, porque la marca «Modo desarrollo» lo usa.
- **Sin comentarios en el código:** regla de Gabriel del 30 nov 2026. La intención va en los nombres (`isSavingRef`, `failureMessage`, `loadContacts`) y en estos apuntes.

## 6. Qué podría romperse

- **Las pruebas de `ContactsScreen` no existen.** Solo están cubiertas las funciones puras. El comportamiento (doble clic, foco, mensajes, «Reintentar») se verifica a mano en la demo. Un cambio futuro en el componente puede romperlo sin que ninguna prueba avise.
- **Si guarda bien y falla la recarga de la lista:** el contacto queda guardado pero la lista muestra el error de lista con «Reintentar», no el de guardado. Es correcto, pero puede confundir.
- **`key={contact.id}`:** depende de que el `id` sea único y estable. Lo asigna la base, así que lo es.
- **Con muchos contactos** la lista es larga y sin búsqueda ni paginación (T-11 y siguientes).
- **El `catch` de `loadContacts` oculta la causa real**, como el de T-08; todavía no hay registro de errores en archivo (T-47).
- **Estado de la verificación:** `tsc`, `biome` y `npm run build` pasan en la máquina de desarrollo. Vitest no corre allí (Node v24.14.0) y la demo manual está pendiente; la salida real de las pruebas es la de CI.

## 7. Preguntas de autoevaluación

1. ¿Por qué `handleSubmit` revisa `isSavingRef.current` y no solo `isSaving`? ¿Qué podría pasar con un doble clic rápido si solo existiera el estado?
2. Si el guardado falla, ¿qué línea del código hace que el texto escrito no se borre, y por qué?
3. ¿Por qué `stageLabel` y `failureMessage` viven en `contacts-view.ts` y no dentro de `ContactsScreen.tsx`? ¿Qué ganamos al probarlas?

### Respuestas

1. Porque `setIsSaving(true)` no cambia el valor en el acto: React lo aplica en el siguiente dibujo. Dos clics rápidos pueden ejecutar el manejador antes de ese dibujo y los dos leerían `isSaving === false`, así que se enviarían dos `createContact` y se crearían dos contactos. El `ref` cambia al instante, por lo que el segundo clic ya lo ve ocupado.
2. En la rama de error solo se llama a `setSaveError(...)`; nunca se llama a `setName('')`, que está únicamente en la rama `ok`. Como el campo es controlado y muestra el estado `name`, el texto sigue ahí.
3. Porque son funciones puras sin React ni `window`, y eso permite probarlas con Vitest sin agregar librerías de interfaz (decisión 1 de la ficha). Ganamos pruebas rápidas de los textos de etapa (todas tienen texto legible y sin guiones bajos) y de qué mensaje se muestra en cada caso.
