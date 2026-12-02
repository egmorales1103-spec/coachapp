# Ficha de tarea — T-56: aplicar la base visual

Estado: **integrada** (#15, #17, #18 y #19, 2 dic 2026) · CRM: CDESK-28 · Entrega 1 · Tamaño M (cuatro PR) · Verificador independiente: **no** (solo interfaz) · Revisión humana: **sí** (aprobación visual del PM)

## Objetivo

Llevar al código la guía de T-55: **colores y tipografía como variables CSS** y los **componentes base** (botón, campo, tabla, aviso, estado vacío y etiqueta), y usarlos en la pantalla de contactos de T-09. Así las pantallas reales (T-12 en adelante) nacen con el estilo y no se rehacen.

## Depende de

- T-09 integrada (pantalla de contactos). Hecho (#12).
- T-55 integrada (#14) y aprobada por Gabriel el 2 dic 2026. El cambio de estado de la guía a «aprobada» va como primer commit de T-56a.
- Sin dependencias nuevas: la fuente y los íconos se copian como archivos con su licencia; no se agregan paquetes a `package.json`.
- Le sigue T-12 y todas las pantallas.

## División

| PR | Rama | Contenido |
|---|---|---|
| T-56a | `feat/base-visual-tokens` | `tokens.css`, `base.css`, fuente Inter, íconos, Política de Seguridad de Contenido y prueba de colores |
| T-56b | `feat/base-visual-componentes` | Los seis componentes y la pantalla de contactos que los usa |

T-56b sale de main después de integrar T-56a.

## Punto de entrada

- `docs/diseno.md`: la fuente de verdad del estilo.
- `src/renderer/index.html`: Política de Seguridad de Contenido.
- `src/renderer/src/styles/`: `tokens.css` y `base.css`.
- `src/renderer/src/assets/fonts/` y `src/renderer/src/assets/icons/`: archivos copiados, cada carpeta con su `LICENSE`.
- `src/renderer/src/components/`: un componente por archivo, con su CSS Module.
- `src/renderer/src/contacts/ContactsScreen.tsx` (de T-09): primera pantalla que los usa.

## Alcance

Entra en T-56a:
- Variables CSS con los nombres de uso de la guía: color, tipografía, espaciado, radios, alturas y foco. Ningún color escrito a mano fuera de `tokens.css`.
- Inter variable, solo `inter-latin-wght-normal.woff2` e `inter-latin-ext-wght-normal.woff2`, con `LICENSE` (OFL 1.1). Se obtiene una sola vez con `npm pack @fontsource-variable/inter@5.3.0`, sin instalarlo.
- Íconos de Lucide 1.85.0 (`npm pack lucide-static@1.85.0`, sin instalarlo): solo los de la sección 7 de la guía, convertidos a un componente `Icon` en JSX para que tomen el color del texto (`currentColor`). `LICENSE` (ISC) en `assets/icons/`.
- `base.css`: fondo, letra, tamaños de texto y anillo de foco global (`:focus-visible`).
- Política de Seguridad de Contenido en `index.html` que permite solo recursos de la propia app (`default-src 'self'`), para que el navegador bloquee cualquier petición externa.
- Prueba en Vitest que recorre `src/renderer/src` y falla si hay un color (`#hex`, `rgb(`, `hsl(`) fuera de `tokens.css`.

Entra en T-56b:
- `Button`: principal, secundario, peligro, desactivado y cargando.
- `TextField`: con etiqueta, ayuda y error asociados para lectores de pantalla.
- `Table`, `Notice` (error, aviso, éxito), `EmptyState` y `Tag` (etapa y estado de cobro, con texto siempre visible).
- La pantalla de contactos usa esos componentes y su zona principal se ve como la maqueta de T-55.
- Foco visible con teclado en todos los componentes.

No entra:
- Barra lateral y navegación: llegan cuando haya más de una pantalla. La comparación con la maqueta es solo de la zona principal.
- Pantallas nuevas (T-12, T-15, T-20…).
- Modo claro (la guía es solo oscura; el claro es idea futura).
- Cambios en `src/main/`, `src/preload/` o `src/shared/`.
- Ícono de la app en `.ico` (otra tarea).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea.

Caso normal
- T-56a: la pantalla actual de T-09 ya muestra fondo oscuro e Inter, y la prueba de colores pasa.
- T-56b: la zona principal de contactos se ve como la maqueta de T-55 (captura lado a lado en el PR).
- Cambiar el acento en `tokens.css` cambia toda la pantalla.
- Todos los componentes se usan con teclado y muestran el foco.

Dato inválido o faltante
- La prueba de colores falla si alguien escribe un color fuera de `tokens.css` (se comprueba agregando uno a propósito y viendo la prueba en rojo).
- `TextField` con error muestra el mensaje y lo anuncia (`aria-describedby`, `aria-invalid`), y no borra lo escrito.
- `Button` en estado cargando no acepta clics (sigue cumpliendo «doble clic crea un solo contacto» de T-09).
- `EmptyState`, `Notice` y `Tag` muestran su texto aunque falte el ícono.

Servicio externo caído
- Sin internet (`npm run dev` con la red desconectada y en el build): la fuente y los íconos cargan igual, y en la pestaña Red de DevTools no hay peticiones externas.
- La Política de Seguridad de Contenido no rompe la app en `npm run dev` ni en `npm run build` (la consola no muestra bloqueos de recursos propios).

## Verificación

- `npm run verificar` con la salida real adjunta en cada PR.
- Prueba de colores en Vitest. Los componentes se prueban a mano con capturas (T-09, decisión 1: sin librería de pruebas de interfaz).
- Revisión visual de Gabriel con la app corriendo.
- Prueba sin red: captura de la pestaña Red sin peticiones externas, en dev y en el build.

## Entrega

- Resumen del cambio, capturas antes y después, y licencia de cada fuente e ícono.
- Archivos tocados y comandos ejecutados, con su salida real.
- Cada PR con menos de 400 líneas (sin contar los `.woff2`).
- Antes del merge de T-56b, Gabriel le explica el cambio a Claude. Apunte con los conceptos nuevos: variables CSS, CSS Modules, Política de Seguridad de Contenido y accesibilidad de formularios.

## Decisiones tomadas

1. **CSS propio** con variables y CSS Modules (ya los soporta Vite). Sin librería de componentes.
2. **Componentes** en `src/renderer/src/components/`, uno por archivo con su `.module.css`.
3. **Íconos como JSX** en un componente `Icon`, no como `<img>`, para que tomen el color del texto.
4. **`Tag` entra como sexto componente** (Gabriel, 2 dic 2026): lo reusan T-12 y los cobros.
5. **Barra lateral fuera** (Gabriel, 2 dic 2026).
6. **Dos PR** (Gabriel, 2 dic 2026).

## Riesgos

- Que la Política de Seguridad de Contenido bloquee el recargado en vivo de Vite en `npm run dev`: se prueba en dev y en build; si dev necesita algo más, se permite solo en dev y se explica en el PR.
- Que el empaquetado no encuentre la fuente en la app instalada: se prueba también con `npm run build`.
- Crecer de más: se limita a los seis componentes de esta ficha.
