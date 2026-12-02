# T-56 explicado: base visual (tokens, fuente, íconos, CSP y componentes)

Fecha: 2026-12-02 · ficha en [docs/tareas/T-56-aplicar-base-visual.md](../tareas/T-56-aplicar-base-visual.md) · guía en [docs/diseno.md](../diseno.md) · maqueta en [docs/diseno/maqueta-contactos.html](../diseno/maqueta-contactos.html)

T-56 quedó en cuatro PR apilados. Cada uno sale del anterior y los cuatro se pueden integrar sin conflictos. Después de ponerlos al día con T-11, el CI se volvió a correr: antes de integrar cada uno, confirmá que su check `verificar` esté en verde. Antes del merge falta lo que le toca a Gabriel: la revisión visual, la prueba sin red y explicar el cambio.

| PR | Rama | Contenido | Tamaño | Base |
| --- | --- | --- | --- | --- |
| [#15](https://github.com/egmorales1103-spec/coachapp/pull/15) | `feat/base-visual-tokens` | T-56a: tokens, fuente Inter, íconos, CSP y prueba de colores | 14 archivos, +430 (136 son licencias) | `main` |
| [#17](https://github.com/egmorales1103-spec/coachapp/pull/17) | `feat/base-visual-campos` | `Button`, `TextField` y el token `superficie-4` | 8 archivos, +262 | #15 |
| [#18](https://github.com/egmorales1103-spec/coachapp/pull/18) | `feat/base-visual-avisos` | `Table`, `Notice`, `EmptyState` y `Tag` | 8 archivos, +257 | #17 |
| [#19](https://github.com/egmorales1103-spec/coachapp/pull/19) | `feat/base-visual-pantalla` | Pantalla de contactos y `App` con los componentes | 6 archivos, +229 / −39 | #18 |

| Dato | Valor |
| --- | --- |
| Pruebas | 341 de 341 en local, en 12 archivos, con T-11 ya en `main`. T-56 agrega `renderer-colors.test.ts` y `field-description.test.ts`, y amplía `contacts-view.test.ts`. |
| Al día con `main` | Sí. La pila se movió encima de T-11 (#16 y #20) el 2 dic 2026. No había archivos en común ni conflictos. |
| Prueba manual | Dev y build revisados desde la depuración remota: Inter cargada, sin bloqueos de CSP y ninguna petición fuera de la app. Los estados de la pantalla se recorrieron en Edge con una `window.api` falsa, sin tocar la base de datos. |
| Dependencias nuevas | Ninguna. La fuente y los íconos se copiaron como archivos con su licencia. |
| Dónde se trabajó | Worktree `c:\dev\coachapp-t56`, para no chocar con la sesión de T-11 en `c:\dev\coachapp`. |

## 1. Qué se construyó

La app dejó de verse como una página web sin estilo y ahora usa la guía visual aprobada: fondo oscuro, letra Inter y un solo color de acento. Hay seis piezas reutilizables (botón, campo, tabla, aviso, estado vacío y etiqueta), y la pantalla de contactos ya está armada con ellas. Las pantallas que siguen (T-12 en adelante) nacen con este estilo y no hay que rehacerlas.

## 2. El flujo

**Al abrir la app:**

1. Electron carga `index.html`. Lo primero que lee el navegador es la Política de Seguridad de Contenido: a partir de ahí, solo acepta scripts, estilos, fuentes e imágenes de la propia app.
2. `main.tsx` importa `tokens.css` y `base.css`. Los tokens declaran las variables (`--color-acento`, `--esp-4`…) y la base pone el fondo, la letra y el anillo de foco.
3. El navegador encuentra texto con la familia `Inter` y descarga el `.woff2` que corresponde según `unicode-range`. El archivo viene de dentro de la app (`out/renderer/assets/`), no de internet.
4. `App` dibuja la marca y la pantalla de contactos, que pide la lista con `window.api.listContacts()`. Mientras llega, el conteo dice «Cargando…».
5. Según la respuesta se ve una de tres cosas: la tabla, el estado vacío o el aviso de error con «Reintentar».

**Al guardar un contacto (la acción principal):**

1. El coach escribe y aprieta Enter o «Guardar».
2. `handleSubmit` revisa `isSavingRef`. Si ya hay un guardado en curso, no hace nada (esto viene de T-09).
3. `isSaving` pasa a `true` y el `Button` cambia a cargando: queda desactivado, con `aria-busy="true"`, el ícono girando y el texto «Guardando…».
4. Si sale bien, se vacía el campo y se recarga la lista. Si falla, el mensaje aparece debajo del campo, enlazado y anunciado, y lo escrito se conserva.
5. En los dos casos, `finally` reactiva el botón y devuelve el foco al campo.

## 3. Archivos tocados

| Archivo | Qué hace |
| --- | --- |
| `src/renderer/index.html` | Agrega la CSP en una etiqueta `<meta>`. |
| `src/renderer/src/main.tsx` | Importa `tokens.css` y `base.css`. |
| `tsconfig.web.json` | `types: ["vite/client"]`: le explica a TypeScript qué es un `.css` o un `.module.css`. |
| `src/renderer/src/styles/tokens.css` | Todas las variables de la guía. Es el único archivo con colores escritos. |
| `src/renderer/src/styles/base.css` | `@font-face` de Inter, `color-scheme: dark`, letra y títulos, y el foco global. |
| `src/renderer/src/assets/fonts/` | Los dos `.woff2` de Inter y su `LICENSE` (OFL 1.1). |
| `src/renderer/src/assets/icons/` | `lucide-icons.tsx` (9 íconos en JSX) y su `LICENSE` (ISC). |
| `src/renderer/src/components/Icon.tsx` | Dibuja un ícono. Es decorativo (`aria-hidden`) salvo que reciba `label`. |
| `components/Button.tsx` y `.module.css` | Botón principal, secundario y de peligro, con los estados desactivado y cargando. |
| `components/TextField.tsx` y `.module.css` | Etiqueta, campo, ayuda o error, enlazados para lectores de pantalla. |
| `components/field-description.ts` | Función pura que decide qué texto describe al campo: el error o la ayuda. |
| `components/Table.tsx`, `Notice.tsx`, `EmptyState.tsx`, `Tag.tsx` y sus `.module.css` | Tabla en tarjeta, aviso de tres tonos, estado vacío y etiqueta. |
| `src/renderer/src/contacts/ContactsScreen.tsx` y `.module.css` | La pantalla de T-09 rearmada con los componentes. |
| `src/renderer/src/contacts/contacts-view.ts` | Textos de la maqueta y funciones puras: `contactCountLabel`, `initialOf` y `stageTone`. |
| `src/renderer/src/App.tsx` y `.module.css` | La marca arriba y los márgenes de la zona principal. |
| `docs/diseno.md` | Estado «aprobada» y el token nuevo `superficie-4` con su contraste. |
| `tests/renderer-colors.test.ts` | Falla si aparece un color fuera de `tokens.css`. |
| `tests/field-description.test.ts` y `tests/contacts-view.test.ts` | Pruebas de las funciones puras nuevas. |

## 4. Conceptos nuevos

**Variables CSS (custom properties).** `--color-acento: #c3d686;` dentro de `:root` declara una variable que cualquier regla puede usar con `var(--color-acento)`. Las variables se heredan como cualquier propiedad CSS, así que declararlas en `:root` (la etiqueta `<html>`) las deja disponibles en toda la página. Si cambiás el valor en un solo lugar, cambia todo lo que lo usa. Por eso existe la regla «ningún color fuera de `tokens.css`», y por eso hay una prueba que la hace cumplir: sin la prueba, un `#fff` suelto en un componente rompería el cambio de color en silencio.

**CSS Modules.** Un archivo que termina en `.module.css` no es global. Vite renombra cada clase con un sufijo único (`.button` pasa a algo como `._button_x7k2`) y entrega un objeto `styles` con los nombres reales. Así, `styles.button` en `Button.tsx` nunca choca con otra clase `.button` de otro componente. Es la diferencia con `base.css`, que sí es global a propósito: el fondo, la letra y el foco aplican a toda la app.

**`@font-face` y `unicode-range`.** `@font-face` le dice al navegador «la familia `Inter` está en este archivo». Se declara dos veces con el mismo nombre, cada una con su `unicode-range`: el archivo latino básico (48 KB) y el latino extendido (85 KB, que trae el ₡). El navegador descarga solo el archivo que necesita para los caracteres que aparecen. Como la URL es relativa, Vite copia el archivo al build con un nombre único (`inter-latin-wght-normal-Dx4kXJAl.woff2`) y reescribe la ruta.

**Política de Seguridad de Contenido (CSP).** Es una lista de orígenes permitidos que el navegador hace cumplir. `default-src 'self'` significa: «solo cargá cosas de este mismo origen». Si mañana alguien agrega por error una fuente de Google Fonts o un script de un CDN, el navegador lo bloquea y lo avisa en la consola. Para una app que promete funcionar sin internet, es la garantía de que de verdad no sale nada. También es una defensa: si un texto malicioso lograra inyectar un `<script src="https://…">`, no se ejecutaría.

**`:focus-visible` y el anillo con `box-shadow`.** `:focus` se activa con mouse y con teclado; `:focus-visible` solo cuando el navegador cree que el usuario navega con teclado. Así el anillo aparece al usar Tab y no molesta al hacer clic. El anillo son dos sombras sin difuminado: una de 2 px del color de fondo (la separación) y otra de 4 px del acento (el anillo). Se usa `box-shadow`, igual que en la maqueta, porque con una sola propiedad dibuja las dos capas: la separación del color de fondo y el anillo.

**`useId` y la prop `ref` en React 19.** Para enlazar `<label htmlFor>` con `<input id>`, cada campo necesita un id único, aunque haya dos `TextField` en la misma pantalla. `useId()` genera uno estable por componente. En React 19, `ref` ya se recibe como una prop más; antes hacía falta envolver el componente en `forwardRef`. Por eso `ContactsScreen` puede pasarle `ref={nameInputRef}` a `TextField` para devolverle el foco.

**Íconos en JSX con `currentColor`.** Un SVG cargado como `<img src="icono.svg">` es una imagen cerrada: no se le puede cambiar el color desde CSS. Dibujado en línea con `stroke="currentColor"`, el trazo toma el `color` del texto que lo rodea. Por eso el mismo ícono `circle-alert` sale rojo en el error y gris en otro lado sin duplicarlo.

**Contraste WCAG.** La relación de contraste compara la luminancia de dos colores, de 1:1 (iguales) a 21:1 (negro y blanco). El nivel AA pide 4.5:1 para texto normal y 3:1 para bordes de controles. El color nuevo `superficie-4` se agregó a la guía con su número calculado (texto blanco encima: 11.1:1) antes de usarlo.

**PR apilados.** Cuando un cambio pasa de 400 líneas, se parte en PR que dependen uno del otro: cada rama sale de la anterior y cada PR apunta a la rama anterior como base. Así cada PR muestra solo sus líneas, pero el orden de integración importa (ver la sección «Cómo se integra»).

## 5. Por qué así y no de otra forma

- **CSS propio y no una librería de componentes.** Vite ya soporta CSS Modules: no se agrega ninguna dependencia ni hace falta aprobarla, y el estilo es exactamente el de la guía y no el de otra marca.
- **La fuente empaquetada y no la del sistema.** Inter se ve igual en cualquier computadora. Segoe UI queda como respaldo si el archivo fallara.
- **Solo 9 íconos.** Son los que usan la zona principal y los componentes. Los de la barra lateral y el buscador entran con esas funciones, para no dejar código muerto.
- **`style-src 'unsafe-inline'` en la CSP.** En desarrollo, Vite inserta el CSS con etiquetas `<style>`, y sin esa excepción la app de desarrollo se vería sin estilos. Los scripts siguen limitados a `'self'`, que es donde está el riesgo real.
- **`vite/client` en tsconfig en lugar de `/// <reference>`.** La línea con triple barra es un comentario, y la regla del 30 nov 2026 no los permite. Agregarlo en tsconfig hace lo mismo.
- **`Tag` como sexto componente y sin barra lateral.** Decisiones de Gabriel del 2 dic 2026. La etiqueta la reusan T-12 y los cobros. La barra lateral llega cuando haya más de una pantalla.
- **«Cliente» destacado con texto blanco y no con color.** La guía reserva los colores para los estados de cobro. Así la etapa se entiende también en escala de grises.
- **El foco vuelve al campo también cuando falla.** Mientras guarda, el botón está desactivado, y si tenía el foco el navegador lo suelta. Devolverlo al campo en `finally` deja al coach listo para corregir y reintentar.
- **Pruebas de funciones puras, no de componentes.** T-09 decidió no agregar una librería de pruebas de interfaz. Lo que se puede probar sin navegador (qué texto describe al campo, el conteo, la inicial) se probó en Vitest. El resto se comprobó en el navegador real.
- **Worktree aparte.** Las dos sesiones (T-11 y T-56) compartían carpeta y rama, y una pisaba a la otra. Con un worktree cada tarea tiene sus archivos, su rama y sus `node_modules`.

## 6. Qué podría romperse

1. **Un color escrito a mano fuera de `tokens.css`.** La prueba lo frena con `#hex`, `rgb(`, `hsl(` y `oklch(`, pero no con nombres como `white` o `red`. Ojo en la revisión.
2. **Una pantalla nueva que trae algo de internet.** La CSP lo bloquea y la app se ve rota en lugar de filtrar datos. El aviso queda en la consola de DevTools.
3. **La fuente en el instalador.** Se comprobó con el build (`out/`), no con el instalador. Si `electron-builder` empaquetara distinto, Inter no cargaría y se vería Segoe UI. No se rompe nada, pero cambia el aspecto.
4. **Los PR apilados integrados en desorden o con squash sin reacomodar.** El PR siguiente mostraría los cambios del anterior otra vez (ver la sección siguiente).
5. **Una sola base de desarrollo.** Las dos carpetas (`coachapp` y `coachapp-t56`) usan `%APPDATA%\coachapp-dev\datos.db`, y la app solo permite una instancia a la vez. Para probar una, hay que cerrar la otra.
6. **La pantalla todavía no usa todo lo que ofrece el canal.** Desde T-11 parte 2, `createContact` acepta teléfono y origen y avisa si el teléfono está repetido. La pantalla manda solo el nombre, así que nunca ve ese aviso. Mostrarlo le toca a T-12.
7. **No probado:** la red desconectada de verdad (se comprobó que no sale ninguna petición, pero sin desconectar) y la pantalla con un lector de pantalla real.

## 7. Tres preguntas de autoevaluación

1. Si mañana el acento cambia de lima a azul, ¿cuántos archivos hay que tocar y qué prueba te avisa si alguien lo hizo mal?
2. ¿Por qué el ícono `circle-alert` puede verse rojo en el error del campo y de otro color en otro lado sin tener dos archivos?
3. Un compañero agrega `<link href="https://fonts.googleapis.com/…">` en `index.html`. ¿Qué pasa al abrir la app y dónde lo ves?

### Respuestas

1. Uno: `tokens.css` (y la guía, para documentarlo). Si alguien escribió el color directamente en un componente, `renderer-colors.test.ts` falla y dice el archivo y el color.
2. Porque está dibujado en JSX con `stroke="currentColor"`: toma el `color` del elemento que lo contiene. El error del campo tiene `color: var(--color-peligro)`, así que el ícono sale rojo.
3. La CSP (`default-src 'self'`) bloquea la petición: la fuente no carga y se usa el respaldo, Segoe UI. En la consola de DevTools aparece un error de «Content Security Policy» que nombra la URL bloqueada.

## Revisión contra los criterios de la ficha

| Criterio | Cumple | Evidencia |
| --- | --- | --- |
| Sin comentarios en el código | Sí | Revisado con grep en todos los archivos nuevos y tocados. |
| T-56a: fondo oscuro e Inter en la pantalla de T-09 | Sí | Captura en dev y verificación desde la depuración remota (`document.fonts.check('14px Inter')` da `true`). |
| Ningún color fuera de `tokens.css` | Sí | `renderer-colors.test.ts`. Con `#34343a` puesto a propósito, falla y señala el archivo. |
| Cambiar un color en `tokens.css` cambia toda la pantalla | Sí | Garantizado por la prueba anterior: todos los componentes usan `var()`. |
| Zona principal como la maqueta | Sí, salvo lo que está fuera de alcance | Capturas lado a lado. Faltan el buscador, el teléfono, el seguimiento y el cobro, que llegan con sus tareas. |
| Foco visible con teclado | Sí | Tab al campo y a «Guardar»: anillo `0 0 0 2px fondo, 0 0 0 4px acento`. |
| `TextField` con error: `aria-invalid` y `aria-describedby`, sin borrar lo escrito | Sí | Recorrido en el navegador y `field-description.test.ts`. |
| `Button` cargando no acepta clics (doble clic crea uno) | Sí | Tres clics seguidos: 1 llamada y 1 fila. |
| `EmptyState`, `Notice` y `Tag` muestran el texto sin ícono | Sí | El ícono es opcional en los tres y el texto se dibuja aparte. Revisado en el código, sin prueba automática. |
| Sin internet: fuente e íconos cargan y no sale ninguna petición | A medias | Dev: 17 peticiones a `localhost`. Build: 4 `file://`. Falta la prueba con la red desconectada de verdad. |
| CSP sin romper dev ni build | Sí | Consola sin bloqueos en los dos. |
| `npm run verificar` con salida real | Sí | Después de ponerse al día con T-11: 341 de 341 en #19 y 329 de 329 en #15. |
| PR de menos de 400 líneas | Sí | Cuatro PR. #15 suma 430, pero 136 son licencias; el código ronda 290. |
| Revisión visual de Gabriel | **Pendiente** | — |

## Decisiones antes del merge

- [ ] **Revisión visual** con `npm run dev` en `c:\dev\coachapp-t56`. Antes hay que cerrar la app abierta desde `c:\dev\coachapp`.
- [ ] **Prueba con la red desconectada** y captura de la pestaña Red, adjunta a #15.
- [ ] **Capturas lado a lado** (maqueta y pantalla) adjuntas a #19.
- [ ] **Cómo se integra la pila** (ver abajo): squash con reacomodo, o merge commit.

## Cómo se integra la pila

Orden obligatorio: **#15 → #17 → #18 → #19.** Nunca uno de arriba antes que el de abajo.

Los PR anteriores del repo se integraron con **squash** (un solo commit por PR). Con PR apilados, el squash tiene una trampa: el commit nuevo en `main` tiene otro identificador que los commits originales de la rama. Entonces el PR siguiente, cuando pasa a apuntar a `main`, vuelve a mostrar los cambios del anterior como si fueran suyos.

Dos maneras de hacerlo bien:

1. **Squash y reacomodo (recomendado, mantiene el historial como siempre).** Después de integrar cada PR, Claude mueve la rama siguiente encima de `main` con `git rebase --onto origin/main <rama-anterior> <rama-siguiente>` y la sube con `git push --force-with-lease`. Después se cambia la base del PR a `main`. El PR vuelve a mostrar solo sus líneas y el CI corre de nuevo.
2. **Merge commit en los cuatro.** No hace falta reacomodar nada, porque los commits originales entran a `main` tal cual. A cambio, el historial muestra los commits sueltos y no uno por PR.

## Guion para explicarlo antes del merge

1. **Qué es.** T-56 lleva al código la guía visual de T-55: fondo oscuro, letra Inter, un solo acento, y seis componentes que van a usar todas las pantallas. La pantalla de contactos de T-09 ya está hecha con ellos.
2. **Dónde vive el estilo.** Todos los colores, tamaños, espacios y radios son variables en un solo archivo, `tokens.css`. Si cambia el acento, se toca una línea. Hay una prueba que falla si alguien escribe un color en otro lado.
3. **Cómo se evita que los estilos choquen.** Lo global (fondo, letra, foco) está en `base.css`. Cada componente tiene su `.module.css`, y Vite le pone a cada clase un nombre único, así que `.button` de un componente no pisa a otro.
4. **Por qué funciona sin internet.** La fuente y los íconos están dentro de la app, con su licencia al lado (OFL e ISC), sin dependencias nuevas. Además hay una Política de Seguridad de Contenido: el navegador solo acepta recursos de la propia app y bloquea cualquier cosa de internet. Lo comprobé: en dev todas las peticiones van a `localhost` y en el build todas son archivos locales.
5. **Accesibilidad.** Todo se usa con teclado y muestra un anillo de foco del color de acento. El campo enlaza su ayuda o su error para que un lector de pantalla los lea, y el error se anuncia solo. Los estados se entienden sin color, porque siempre llevan texto.
6. **El doble clic sigue protegido.** Mientras guarda, el botón queda desactivado y muestra «Guardando…», y el `ref` de T-09 sigue frenando la segunda llamada. Probado: tres clics seguidos crean un solo contacto.
7. **Qué cambió de comportamiento.** Después de guardar, el foco vuelve al campo también cuando falla. Los textos son los de la maqueta.
8. **Qué no está, a propósito.** La barra lateral, el buscador, el teléfono, el seguimiento y el cobro en la tabla. Llegan con sus tareas.
9. **Cómo se integra.** Son cuatro PR en pila, en orden #15, #17, #18, #19. Si se usa squash, después de cada uno hay que reacomodar la rama siguiente sobre `main`.
10. **Riesgos a vigilar.** Colores escritos por nombre (`white`), que la prueba no detecta. La fuente en el instalador, que todavía no se probó. Y que las dos carpetas comparten la base de desarrollo, así que solo puede haber una app abierta a la vez.
