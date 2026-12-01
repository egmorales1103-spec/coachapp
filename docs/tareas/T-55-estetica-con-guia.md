# Ficha de tarea — T-55: definir la estética con guía

Estado: **borrador para aprobar** · CRM: CDESK-27 · Entrega 1 (se puede empezar ya, en paralelo con la Entrega 0) · Tamaño M (una sesión) · Verificador independiente: **no** (documento) · Revisión humana: **sí** (la guía la aprueba el PM)

## Objetivo

Escribir la guía visual de CoachDesk en `docs/diseno.md` (paleta, tipografía, espaciado y componentes base) y una maqueta de la pantalla de contactos, para que T-56 la aplique y las pantallas de la Entrega 1 no se rehagan. **No toca `src/`.**

## Depende de

- Nada (plan: «no es código ni depende de otra tarea»).
- **Antes de empezar, Gabriel entrega las referencias**: 2 a 5 apps o capturas que le gusten y, si quiere, qué skills de diseño usar. Sin referencias, la sesión propone tres direcciones y Gabriel elige una antes de seguir.
- Le sigue T-56 (aplicar la base visual).

## Punto de entrada

- `docs/ficha_arranque.md`: quién usa la app (un coach, en su computadora, sin internet).
- `docs/diagrama_flujo_app.html`: pantallas y flujos previstos.
- Archivos nuevos: `docs/diseno.md` y `docs/diseno/maqueta-contactos.html` (HTML estático, abre con doble clic, sin internet).

## Alcance

Entra:
- Paleta con nombres de uso (fondo, texto, primario, peligro, aviso, éxito, borde), en oscuro (decisión de Gabriel, 1 dic 2026). Contraste mínimo AA (4.5:1 en texto normal), comprobado y anotado junto a cada par.
- Colores de estado de cobro (pendiente, vencido, pagado, anulado) y de etapa, distinguibles también sin color (texto o ícono).
- Tipografía: una familia **con licencia libre** (OFL o similar) que se pueda guardar dentro de la app, con tamaños y pesos; o la fuente del sistema de Windows si se prefiere no empaquetar nada.
- Escala de espaciado y radios.
- Componentes base descritos con sus estados: botón (principal, secundario, peligro, desactivado, cargando), campo (normal, con error, desactivado), tabla, aviso (error, aviso, éxito) y estado vacío.
- Íconos: un set libre que se pueda guardar dentro de la app, con su licencia anotada.
- Formato de montos en colones y de fechas, como texto de guía (la función es otra tarea).
- Maqueta de la pantalla de contactos (lista, alta, estado vacío y error) en HTML estático.

No entra:
- Cambios en `src/` (T-56).
- Modo claro. Gabriel eligió solo oscuro el 1 dic 2026; el claro queda como idea futura.
- Descargar fuentes o íconos desde internet en tiempo de ejecución: la app funciona sin internet.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea.

Caso normal
- `docs/diseno.md` tiene paleta, tipografía, espaciado, componentes y estados, con la licencia y el origen de cada fuente e ícono.
- La maqueta abre sin internet (se prueba con la red desconectada) y muestra lista, alta, estado vacío y error.

Dato inválido o faltante
- Cada par de colores de texto y fondo tiene su contraste anotado y cumple AA; si uno no cumple, se cambia.
- Cada estado (cobro, etapa) se entiende también en escala de grises.

Servicio externo caído
- La maqueta y la guía no dependen de ningún recurso remoto (CDN, Google Fonts): se comprueba con la red desconectada.

## Verificación

- Revisión de Gabriel con la maqueta abierta y la red desconectada.
- Comprobación del contraste con una herramienta o cálculo anotado en la guía.
- No hay `npm run verificar` porque no cambia código; si el PR toca algo fuera de `docs/`, se corre igual.

## Entrega

- `docs/diseno.md` y la maqueta, en un PR de solo documentos, rama `docs/guia-visual`.
- Lista de las referencias usadas y qué se tomó de cada una.
- Antes del merge, Gabriel aprueba la guía (criterio de cierre de la Entrega 1: «las pantallas usan la guía visual aprobada»).

## Decisiones de diseño a confirmar antes de programar

1. **Referencias:** Gabriel entregó seis el 1 dic 2026 (íconos y apps oscuras estilo Apple). Ver `docs/diseno.md`, sección 2.
2. **Fuente empaquetada o del sistema:** recomendado una fuente libre empaquetada, para que se vea igual en toda computadora. Alternativa: Segoe UI del sistema, cero peso extra.
3. **Íconos:** recomendado un set libre en SVG, copiando solo los que se usan.

## Riesgos

- Elegir una fuente o íconos sin licencia clara: se anota la licencia o no se usa.
- Una guía demasiado grande para una sesión: se limita a lo que usan las pantallas de la Entrega 1.
