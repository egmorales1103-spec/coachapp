# Ficha de tarea — T-64: que las acciones de Cobros no queden cortadas, y ancho mínimo de la ventana

Estado: **propuesta, pendiente de aprobación de Gabriel** · CRM: CD-T-64 en `docs/plan_crm.json` (se actualiza al aprobar) · Entrega 2 · Tamaño S · Verificador independiente: **no** (plan; no toca canales ni reglas) · Revisión humana: **sí** (es la pantalla de cobros) · Aprobación previa: no · Depende de: T-28b y T-33

Nace del hallazgo del verificador de T-33 (10 dic 2026): la tabla de Cobros ya era más ancha que su tarjeta antes de agregar el botón de recordatorio. No crea migraciones ni agrega dependencias.

## Objetivo

En la sección «Cobros», con la ventana angosta, la última columna —la de las acciones— queda cortada o directamente fuera de la tarjeta, y el coach no puede registrar un pago ni anular sin agrandar la ventana. Pasa porque la tarjeta de la tabla recorta lo que se sale (`overflow: hidden`) y nada impide achicar la ventana. Con esta tarea, lo que no entra se puede alcanzar, y la ventana deja de poder achicarse hasta romper la pantalla.

**Qué no resuelve:** no rediseña la tabla ni reduce la cantidad de columnas; no agrega buscar, paginar ni ordenar.

## Por qué pasa

- `src/renderer/src/components/Table.module.css`: `.card { overflow: hidden; }` recorta todo lo que sobresale; no hay desplazamiento horizontal.
- La tabla de Cobros tiene siete columnas (contacto, plan, mes, fecha límite, monto, estado y acciones) y en la última caben hasta dos botones más el de recordatorio.
- `src/renderer/src/App.module.css`: la barra lateral ocupa 232 px fijos y el contenido tiene 1120 px de máximo; lo que queda para la tabla depende del ancho de la ventana.
- `src/main/index.ts`: la ventana se crea en 1200 × 800 **sin `minWidth` ni `minHeight`**, así que se puede achicar hasta dejar la tabla en unos pocos centímetros.

## Punto de entrada

- `src/main/index.ts`: `createWindow`, para el tamaño mínimo.
- `src/renderer/src/components/Table.module.css` y `Table.tsx`: la tarjeta que recorta.
- `src/renderer/src/charges/ChargesScreen.module.css`: `.rowActions` y el apaño `.reminder { width: 0; min-width: 100%; }`.
- `docs/diseno.md`: queda escrito el ancho mínimo y cómo se comporta una tabla ancha (decisión 5).
- Pruebas: `tests/charges-view.test.ts` no cambia; la comprobación es visual, con Playwright a varios anchos.

## Alcance

Entra:
1. **La tarjeta de la tabla permite desplazamiento horizontal** cuando la tabla no entra, en vez de recortarla (decisión 1). La zona que se desplaza se puede alcanzar con el teclado y se anuncia como región con nombre, para que no quede contenido inalcanzable para quien no usa mouse.
2. **Ancho y alto mínimos de la ventana** en `createWindow`: `minWidth` 1000 y `minHeight` 640 (decisión 2). La ventana sigue abriendo en 1200 × 800.
3. **Las acciones no se parten raro:** los botones de la última columna no se cortan a media palabra, y el de recordatorio sigue en su propia línea, como se aprobó en T-33, pero con una regla de CSS legible en vez del apaño de `width: 0` (decisión 3).
4. **Las otras cinco tablas** (contactos, planes, membresías, conversión y copias) se revisan al mismo ancho mínimo, porque comparten el componente (decisión 1).
5. **Capturas a tres anchos** (1000, 1200 y 1600 px) en la descripción del PR, con el conjunto ficticio.

No entra:
- Recordar el tamaño y la posición de la ventana entre aperturas (decisión 4).
- Ocultar columnas, agruparlas o convertir la tabla en tarjetas en pantallas chicas (decisión 1, alternativa b).
- Un menú «⋯» de acciones: sería un componente nuevo que diseñar y hacer accesible.
- Fijar la columna de acciones a la derecha mientras se desplaza.
- Cambiar textos, orden, filtros o totales de Cobros.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- Los colores, radios y espaciados siguen saliendo de las variables de `docs/diseno.md`; no se escribe ningún valor suelto.

Caso normal
- Con la ventana en su mínimo, en las cinco filas de ejemplo de Cobros se puede llegar a **todos** los botones de acción y usarlos; ninguno queda cortado ni fuera de la tarjeta.
- Con la ventana en 1200 y en 1600, la tabla se ve como hoy: sin barra de desplazamiento y sin cambios visuales.
- El botón de recordatorio sigue en su línea, con su texto completo y su motivo de bloqueo debajo cuando falta el teléfono.
- Registrar un pago y anular siguen funcionando igual, con sus formularios.
- Las otras cinco tablas se ven bien al ancho mínimo.
- La zona desplazable se alcanza con Tab y se mueve con las flechas; el foco nunca queda sobre un botón invisible.

Dato inválido o faltante
- Un nombre de contacto de 100 caracteres y un plan de 60: la fila se ve completa o se puede alcanzar desplazándose; no empuja las acciones fuera de alcance.
- Una fila sin teléfono (recordatorio bloqueado): el motivo se lee entero.
- La fila de aviso que aparece debajo tras intentar un recordatorio ocupa el ancho de la tabla y no desacomoda las columnas.
- Con cero cobros en el filtro, el estado vacío ocupa el ancho de la tarjeta sin barra de desplazamiento.

Servicio externo caído
- Con el zoom de Windows en 150 % y con el texto del sistema agrandado, las acciones siguen alcanzables (es el caso más parecido a «la pantalla del coach no es la mía»).
- Error al cargar la lista: el aviso y «Reintentar» se ven completos al ancho mínimo.
- Sin internet: igual, no cambia nada de esta pantalla.

## Verificación

- `npm run verificar` con la salida real.
- Prueba manual con Playwright a 1000, 1200 y 1600 px de ancho, con capturas, en «Cobros» y en las otras cinco tablas.
- Prueba manual de Gabriel en la app: intentar achicar la ventana por debajo del mínimo y comprobar que Windows no lo permite.
- Sin verificador independiente (plan): no toca canales, reglas ni datos.

## Entrega

- Rama `fix/ancho-de-cobros`, PR chico, con las capturas en la descripción.
- Resumen con los archivos tocados y la salida real de los comandos.
- Al cerrar: T-64 en el plan y en el CRM, y la línea nueva en `docs/diseno.md`. Obliga a generar un candidato nuevo (ver T-52).

## Decisiones de diseño (pendientes de aprobación)

1. **Arreglarlo en el componente `Table`, con desplazamiento horizontal.** Recomendado: **sí**. Las seis tablas comparten el problema y la solución es una línea de CSS más la accesibilidad de la zona desplazable. Alternativa a: tocar solo `ChargesScreen.module.css`; deja el mismo defecto latente en las otras cinco. Alternativa b: esconder columnas o pasar a tarjetas cuando la ventana es angosta; se ve mejor, pero es rediseñar la tabla y no cabe en una tarea S.
2. **Ancho mínimo de 1000 px y alto mínimo de 640 px.** Recomendado: **sí**. Entra cómodo en una pantalla de 1366 × 768, que es lo más chico que se encuentra hoy en una laptop de trabajo, y deja a la tabla de Cobros casi completa. Alternativa a: 1200, el tamaño en que abre; garantiza que nunca haga falta desplazarse, pero impide poner la app al lado de otra ventana. Alternativa b: no poner mínimo y confiar en el desplazamiento; con la ventana muy chica la pantalla queda inservible igual.
3. **Cómo se acomodan los botones de la fila.** Recomendado: **que no se corten las palabras y que el de recordatorio siga ocupando su propia línea**, con `flex-basis` en vez del apaño actual de `width: 0; min-width: 100%`. Alternativa: botones solo con ícono para ahorrar ancho; un coach no reconoce «anular» por un ícono y la ficha pide estados y acciones con texto.
4. **Recordar el tamaño de la ventana.** Recomendado: **fuera de esta tarea**. Guardar tamaño y posición implica decidir dónde se guardan (otro archivo de configuración, como `respaldo.json`) y qué pasa si el coach desconecta un monitor. Es una tarea S aparte, si Gabriel la quiere.
5. **Escribirlo en `docs/diseno.md`.** Recomendado: **sí**: el ancho mínimo y la regla «una tabla que no entra se desplaza, no se recorta». Así la próxima pantalla nace bien. La guía la aprobó el PM, por eso se pregunta antes de tocarla.

## Riesgos

- **Cambiar el recorte de la tarjeta puede afectar las esquinas redondeadas y cualquier elemento que hoy se salga a propósito** (un panel, un aviso dentro de una fila). En CSS, pedir desplazamiento en un eje obliga a recortar el otro. Por eso se revisan las seis tablas y los formularios de pago y anulación, que viven dentro de filas.
- **Una zona desplazable sin teclado deja contenido inalcanzable.** Se mitiga haciéndola enfocable y nombrándola.
- **Un mínimo muy grande molesta en pantallas chicas**; uno muy chico no arregla nada. De ahí la decisión 2, con la medida tomada del tamaño real de la tabla.
- **Las capturas de Playwright pueden salir en blanco** si la ventana queda tapada (ver `docs/pruebas/T-65-estado-ventana-en-blanco.md`). Se traen al frente antes de medir.

## Preguntas para Gabriel

1. ¿Confirmás **1000 × 640** como tamaño mínimo de la ventana? Es lo único de esta tarea que cambia cómo se comporta la app fuera de la pantalla de Cobros.
2. ¿Aprobás tocar `docs/diseno.md` (decisión 5) para dejar escrito el mínimo y la regla de las tablas anchas?
3. ¿Querés que «recordar el tamaño de la ventana» (decisión 4) se agregue como tarea aparte, o queda fuera del MVP?
