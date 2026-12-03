# Ficha de tarea — T-15: pantalla del pipeline (etapas, reingreso y seguimientos)

Estado: **aprobada (3 dic 2026): decisiones 1 a 8 como se propusieron; arrastrar tarjetas pasa a T-58; sin historial de etapas; sección «Seguimientos» entra como T-15d; advertencia de salud informativa, sin prohibir** · CRM: CDESK-32 (CD-T-15 en `docs/plan_crm.json`) · Entrega 1 · Tamaño M (cuatro PR) · Verificador independiente: **no** (T-15a y T-15b usan canales verificados en T-13 y T-14; el canal de T-15c solo lee y reutiliza `isFollowUpOverdue`, decisión 7) · Revisión humana: **sí** (aprobación visual del PM)

## Objetivo

Que el coach pueda, desde la interfaz, **mover a una persona de etapa** (con el reingreso de perdidos y ex clientes), **fijar, cambiar y completar su próximo seguimiento** con una nota corta, **ver el pipeline** (quién está en cada etapa) y **ver todos sus seguimientos pendientes por fecha**, con los atrasados marcados (ficha, flujo «Registrar y seguir un contacto»; D10, D21, D23). Junto a la nota del seguimiento, una advertencia informativa sobre datos de salud (D18, decisión 9).

Hoy los canales de T-13 y T-14 aceptan todo eso, pero ninguna pantalla los usa: el detalle muestra la etapa solo para leer (T-12, decisión de alcance).

## Depende de

- T-13 integrada: canal `contacts:changeStage`, `allowedNextStages(from, 'manual')` y los códigos de error de `canChangeStage`.
- T-14 integrada: canales `followUps:setNext`, `followUps:complete` y `followUps:listForContact`, con `overdue` ya calculado en el proceso principal.
- T-12 integrada: `ContactsScreen`, `ContactDetail`, `ContactForm`, `SelectField` y la búsqueda.
- Guía visual (`docs/diseno.md`): etapas como etiquetas neutras, «atrasado» en color aviso junto a la fecha (sección 3), ícono `kanban` ya en la lista de la sección 7.
- Le siguen T-20 (convertir a cliente desde el detalle), T-21 (conjunto ficticio con un lead en cada etapa), T-35 (seguimientos atrasados en el dashboard, con la misma regla) y T-58 (arrastrar tarjetas en el pipeline).

## Punto de entrada

- `src/renderer/src/contacts/ContactDetail.tsx`: hoy muestra la etapa con `Tag`. Las secciones nuevas van en componentes propios (`StageSection.tsx`, `FollowUpSection.tsx`) para que el detalle no crezca de más.
- `src/renderer/src/contacts/contacts-view.ts` (o archivos hermanos `stage-view.ts` y `follow-up-view.ts`): textos y funciones puras, probadas sin librería de pruebas de interfaz (T-09, decisión 1).
- T-15c: `src/shared/ipc.ts`, `src/main/follow-ups/` y `src/preload/index.ts` para el canal de lectura; `src/renderer/src/App.tsx` para la navegación.
- T-15d: `src/renderer/src/follow-ups/FollowUpsScreen.tsx` (nuevo), con sus funciones puras en `follow-ups-view.ts`.
- Pruebas: `tests/stage-view.test.ts`, `tests/follow-up-view.test.ts`, en T-15c `tests/follow-ups-pending.test.ts` y en T-15d `tests/follow-ups-view.test.ts`.

## División

| PR | Rama | Contenido |
|---|---|---|
| T-15a | `feat/pipeline-etapa-detalle` | Mover de etapa y reingresar desde el detalle. Solo canales existentes |
| T-15b | `feat/pipeline-seguimientos-detalle` | Sección de seguimientos en el detalle (pendiente, fijar, cambiar, completar, historial de hechos) con la advertencia de datos de salud. Solo canales existentes |
| T-15c | `feat/pipeline-tablero` | Canal de lectura de seguimientos pendientes, vista «Pipeline» con una columna por etapa, navegación lateral (Contactos y Pipeline) y columna «Próximo seguimiento» en la lista de contactos |
| T-15d | `feat/seguimientos-pendientes` | Sección «Seguimientos» en la navegación: todos los pendientes agrupados por fecha, con el canal de T-15c |

Cada parte sale de `main` después de integrar la anterior. T-15a, T-15b y T-15d no tocan `src/shared/ipc.ts`, `src/main/` ni `src/preload/`. Estimado: unas 250 líneas T-15a, unas 350 T-15b, unas 350 T-15c y unas 250 T-15d. *Suposición:* si T-15c pasa de 400, la columna de la lista de contactos sale como un PR aparte.

## Alcance

Entra en T-15a (etapa):
- En el detalle, una sección «Etapa» con la etiqueta actual y **un botón por cada destino que devuelve `allowedNextStages(etapa, 'manual')`**. La pantalla no tiene su propia lista de transiciones (riesgo de T-13).
- Desde `lead`, `contactado` o `negociando`: «Mover a Lead», «Mover a Contactado», «Mover a Negociando» y «Marcar como perdido» (menos la etapa actual).
- **Reingreso (D10):** desde `perdido` o `ex_cliente`, los botones dicen «Reingresar como Contactado» y «Reingresar como Negociando», con la ayuda «Se conserva su historial.».
- **`cliente`:** sin botones, con el texto «Pasa a ex cliente al cerrar su última membresía.» (T-29).
- **Pasar a cliente no aparece aquí:** llega con «Convertir a cliente» en T-20. *Suposición: ni siquiera un botón desactivado, para no prometer algo que todavía no existe.*
- **Pasar a perdido pide confirmar en el mismo lugar** (sin ventana del sistema): «¿Marcar a Ana Pérez como perdido? Para volver, reingresa como contactado o negociando.» con «Marcar como perdido» y «Cancelar». Los demás movimientos no piden confirmación (decisión 2).
- Al moverse, la etiqueta y los botones se actualizan con el contacto que devuelve el canal, y un `Notice` de éxito corto dice «Ahora está en Negociando.». Los errores del canal se muestran con su mensaje en un `Notice` de error; la etapa mostrada no cambia.
- Doble clic: una sola llamada (mismo mecanismo que T-09). Mientras se mueve, todos los botones de la sección quedan desactivados.

Entra en T-15b (seguimientos):
- En el detalle, una sección «Próximo seguimiento» que se carga con `followUps:listForContact`.
- **Sin pendiente:** «Sin seguimiento pendiente» y un botón «Fijar seguimiento».
- **Con pendiente:** fecha con el formato de la guía («5 dic 2026») o «Sin fecha», la palabra «atrasado» en color aviso si `overdue` es `true` (lo calcula el proceso principal; la pantalla no calcula «hoy»), la nota, y los botones «Cambiar» y «Marcar como hecho».
- **Formulario de seguimiento** (fijar y cambiar): fecha opcional y nota obligatoria de una línea, de 1 a 200 caracteres, con `maxLength` 200. Fecha con `<input type="date">` nativo dentro de `TextField` (decisión 4). Al cambiar, se precarga con el pendiente. «Cancelar» descarta sin preguntar (como T-12, decisión 6).
- **Advertencia de datos de salud (D18)**, siempre visible como párrafo propio debajo del campo nota (también cuando la nota tiene un error; decisión 13), informativa y sin prohibir (decisión 9): «Ojo: los datos de salud tienen protección especial por ley.» *Suposición: texto para revisar en el PR.* No se intenta detectar palabras de salud en la nota ni se bloquea nada (decisión 5).
- **Marcar como hecho:** abre en el mismo lugar «¿Fijar el próximo?» con el formulario vacío y dos botones: «Hecho y fijar el próximo» (llama a `followUps:complete` con `next`) y «Hecho, sin próximo» (sin `next`). Una sola llamada en los dos casos, así lo hecho y lo nuevo van en la misma transacción (T-14).
- **Seguimientos hechos:** debajo, una lista «Hechos» del más reciente al más viejo, con fecha de hecho y nota. Sin hechos, no se muestra la lista. *Suposición: se muestran todos; un contacto tiene pocos.*
- Errores por campo: los códigos de fecha van debajo de la fecha y los de nota debajo de la nota; los demás en un `Notice` arriba del formulario. Lo escrito no se borra.
- La etiqueta de etapa y la sección de seguimientos son independientes: si una falla al cargar, la otra se sigue viendo, con su propio «Reintentar».

Entra en T-15c (tablero):
- **Canal de lectura nuevo** `followUps:listPending`: devuelve `{ today, items }`, donde `today` es la fecha local de hoy (D20) e `items` es el seguimiento pendiente de cada contacto que tenga uno, con `overdue` calculado con `isFollowUpOverdue`, en una sola consulta parametrizada. Sin entrada. `today` sirve para mostrar «Hoy» (como en la maqueta) sin que la pantalla calcule la fecha. Ver decisión 7.
- **Navegación lateral** con dos secciones, «Contactos» (`users`) y «Pipeline» (`kanban`), con estado de React como en T-12 (decisión 3 de T-12). «Seguimientos» llega en T-15d; las demás secciones de la maqueta (Inicio, Cobros, Respaldo) no aparecen hasta que existan.
- **Vista «Pipeline»:** una columna por etapa en el orden de `CONTACT_STAGES`, con el nombre de la etapa y su cantidad. Cada tarjeta muestra el nombre y el próximo seguimiento («5 dic 2026», «Sin fecha», «—» si no tiene, y «atrasado» si corresponde). Dentro de cada columna, primero los atrasados, después por fecha más cercana y al final los que no tienen fecha ni seguimiento. Al hacer clic (o Enter) en una tarjeta se abre el detalle; al volver, se vuelve al pipeline.
- **Sin arrastrar tarjetas en esta tarea** (decisión 6): los movimientos se hacen desde el detalle. Arrastrar llega en T-58.
- Columnas `perdido` y `ex_cliente` plegadas por defecto con su cantidad visible y un botón para desplegarlas. *Suposición, para que el tablero no se llene de gente que ya no se sigue.*
- **Columna «Próximo seguimiento» en la lista de contactos**, como en la maqueta, con el mismo dato del canal nuevo: «Hoy» si la fecha es `today`, la fecha con el formato de la guía si no, «atrasado» si corresponde y «—» sin pendiente. La columna «Cobro del mes» sigue fuera (T-28).
- Estado vacío del pipeline: el `EmptyState` de contactos con un botón «Ir a contactos».

Entra en T-15d (sección «Seguimientos», decisión 10):
- Tercera entrada en la navegación lateral: «Seguimientos» (`calendar-check`, ya en la guía, sección 7).
- Lista de **todos los seguimientos pendientes**, con `contacts:list` y `followUps:listPending` (sin canal nuevo), agrupada en: «Atrasados», «Hoy», «Próximos» (por fecha, del más cercano al más lejano) y «Sin fecha». Cada fila muestra el nombre, la etapa, la fecha y la nota. Un grupo vacío no se muestra.
- Los de contactos `perdido` van en un último grupo, «Perdidos», ordenados por fecha y nunca marcados como atrasados (D23). *Suposición:* se muestran igual, porque el coach decidió fijarles un seguimiento, pero aparte, para que una fecha pasada no parezca olvidada.
- Al hacer clic (o Enter) en una fila se abre el detalle del contacto, donde se completa o cambia (T-15b); al volver, se vuelve a «Seguimientos» con la lista recargada.
- Sin pendientes: `EmptyState` con «No tenés seguimientos pendientes» y «Ir a contactos».
- Errores: si falla cualquiera de los dos canales, `Notice` de error con «Reintentar» y ninguna lista a medias.

No entra:
- **Convertir a cliente** (T-19 y T-20) y **cerrar membresía** (T-29).
- **Arrastrar y soltar** en el tablero: T-58 (decisión 6).
- **Historial de etapas** en la pantalla: no entra en el MVP (decisión de Gabriel, 3 dic 2026). Se sigue guardando (D10).
- Completar o cambiar un seguimiento directamente desde la sección «Seguimientos»: se hace en el detalle. *Suposición, para no duplicar el formulario.*
- Recordatorios o notificaciones del sistema operativo (T-14, «No entra»).
- Contar atrasados para el dashboard (T-35); aquí solo se muestran.
- Filtrar el pipeline por origen o buscar dentro del tablero. *Suposición: no lo pidió Gabriel.*

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea.
- T-15a y T-15b: el diff no toca `src/shared/ipc.ts`, `src/main/` ni `src/preload/`. Ningún color fuera de `tokens.css` (la prueba de colores de T-56a sigue en verde).
- Ningún campo, ayuda, ejemplo, prueba ni captura usa datos de salud. Solo datos ficticios.
- Los botones de etapa salen de `allowedNextStages`; una prueba recorre las seis etapas y compara los botones con la tabla de T-13.

### T-15a: etapa

Caso normal
- `lead → negociando`: la etiqueta dice «Negociando», los botones cambian a los destinos de `negociando` y aparece «Ahora está en Negociando.». Al volver a la lista, la etapa está actualizada.
- `negociando → lead` (retroceso, D21): permitido.
- `contactado → perdido` con confirmación: queda «Perdido» y los botones pasan a «Reingresar como Contactado» y «Reingresar como Negociando».
- `perdido → contactado` y (con un ex cliente de la base de desarrollo, creado con datos de prueba) `ex_cliente → negociando`: reingreso permitido.
- Un `cliente` no muestra botones y sí el texto de T-29.

Dato inválido o faltante
- «Cancelar» en la confirmación de perdido: no se llama al canal y la etapa no cambia.
- El canal responde un error (por ejemplo `stage-unchanged`, si otra ventana ya lo movió): se ve el mensaje del canal y la etapa mostrada es la última guardada; «Reintentar» recarga el contacto.
- Doble clic en un botón de etapa: una sola llamada al canal y una sola fila nueva en el historial.
- Contacto borrado o inexistente (`contact-not-found`): el aviso de T-12b con «Volver».

Servicio externo caído
- Base de solo lectura (en la base de desarrollo, con datos de prueba): aparece el mensaje de `stage-change-failed`, la etapa no cambia y los botones vuelven a estar activos.
- Si la promesa del canal se rechaza: mensaje genérico, sin quedar en «Moviendo…».
- Sin internet: igual que el caso normal.

### T-15b: seguimientos

Caso normal
- Fijar con fecha y nota: aparece como pendiente con su fecha y nota. Fijar sin fecha: dice «Sin fecha» y nunca «atrasado».
- Cambiar el pendiente: se ven la fecha y la nota nuevas, sin pasar el anterior a «Hechos» (T-14, decisión 2).
- Fecha de ayer con el contacto `negociando`: dice «atrasado». Con el contacto `perdido`: no lo dice (D23).
- «Hecho y fijar el próximo»: el anterior pasa a «Hechos» con la fecha de hoy y el nuevo queda pendiente. «Hecho, sin próximo»: queda «Sin seguimiento pendiente».
- La advertencia de datos de salud se ve junto a la nota, en fijar, cambiar y completar.
- Mover de etapa en T-15a a `perdido` con un pendiente atrasado: la palabra «atrasado» desaparece, porque la sección se recarga después de cada cambio de etapa. Si el formulario de seguimiento estaba abierto, lo escrito se pierde (decisión 16).

Dato inválido o faltante
- Nota vacía, solo espacios o de más de 200 caracteres: error debajo de la nota con el mensaje del canal; la fecha conserva lo escrito.
- Nota pegada con saltos de línea: el campo de una línea los quita al pegar y se guarda lo que se ve (decisión 15). Si igual llegara un salto de línea al canal, el error aparece debajo de la nota.
- Fecha a medio escribir (por ejemplo, sin año): no se llama al canal y aparece «Completá la fecha o dejala vacía.» debajo de la fecha; lo escrito se conserva (decisión 14).
- Fecha pasada: se acepta y queda «atrasado» (T-14, decisión 1).
- Doble clic en «Guardar», «Hecho y fijar el próximo» o «Hecho, sin próximo»: una sola llamada.
- Marcar como hecho cuando otra ventana ya lo completó (`follow-up-no-pending`): mensaje del canal y la sección se recarga.

Servicio externo caído
- Base de solo lectura: el mensaje de falla del canal; lo escrito se conserva; el pendiente sigue igual. Al completar con «fijar el próximo», el pendiente **no** pasa a hecho (transacción de T-14).
- Falla al cargar la sección: `Notice` de error con «Reintentar» dentro de la sección; la etapa y los datos del contacto se siguen viendo.
- Sin internet: igual que el caso normal.

### T-15c: tablero y lista

Caso normal
- Con un contacto en cada etapa, cada columna tiene su cantidad correcta y las de `perdido` y `ex_cliente` empiezan plegadas.
- Un atrasado aparece primero en su columna, con «atrasado»; un perdido con fecha pasada no dice «atrasado».
- Abrir el detalle desde una tarjeta, mover de etapa y volver: la tarjeta está en la columna nueva.
- La lista de contactos muestra «Próximo seguimiento» con el mismo dato que el tablero.
- `followUps:listPending` devuelve exactamente un elemento por contacto con pendiente y el mismo `overdue` que `followUps:listForContact` para ese contacto (prueba automática).

Dato inválido o faltante
- Sin contactos: estado vacío con «Ir a contactos».
- Contactos sin seguimiento: tarjeta con «—», al final de su columna.
- Una etapa sin contactos: columna con «0» y sin tarjetas, sin mensaje de error.

Servicio externo caído
- Si `contacts:list` falla: `Notice` de error con «Reintentar» y ningún tablero a medias.
- Si solo falla `followUps:listPending`: el tablero y la lista se ven con las etapas, y la columna de seguimiento dice «No se pudo cargar» con «Reintentar». *Suposición; ver decisión 7.*
- Base de solo lectura: el tablero se lee igual (solo lectura).
- Con 5000 contactos ficticios generados en la prueba (no en la base), `followUps:listPending` responde en menos de 100 ms y agrupar por etapa en el renderer tarda menos de 50 ms. *Suposición: umbrales para revisar.*

### T-15d: sección «Seguimientos»

Caso normal
- Con pendientes de ayer, de hoy, de la semana que viene y sin fecha: cada uno aparece en «Atrasados», «Hoy», «Próximos» y «Sin fecha», respectivamente; «Próximos» va del más cercano al más lejano.
- Un perdido con fecha de ayer aparece en el grupo «Perdidos», sin decir «atrasado», y no en «Atrasados» (decisión 10).
- Abrir una fila, marcar el seguimiento como hecho en el detalle y volver: ya no está en la lista.
- Los grupos usan `today` del canal; con zonas horarias opuestas la agrupación da lo mismo (prueba como la de T-16).

Dato inválido o faltante
- Sin pendientes: el estado vacío con «Ir a contactos».
- Un pendiente cuyo contacto no está en `contacts:list` (por ejemplo, si cambió entre las dos lecturas): no se muestra y no rompe la pantalla.

Servicio externo caído
- Si falla `contacts:list` o `followUps:listPending`: `Notice` de error con «Reintentar» y ninguna lista a medias.
- Sin internet: igual que el caso normal.

## Verificación

- `npm run verificar` con la salida real adjunta en cada PR.
- Pruebas automáticas de las funciones puras: botones de cada etapa (tabla de 6 casos contra `allowedNextStages`), textos de reingreso, campo de cada código de error de seguimiento, formato de fecha del seguimiento con otra zona horaria (como T-16), orden de las tarjetas dentro de una columna y agrupación por etapa.
- T-15c: pruebas del canal nuevo en `tests/follow-ups-pending.test.ts` (uno por contacto, `overdue` igual al de `listForContact`, perdido nunca atrasado, `today` igual a la fecha local, entrada ignorada, base cerrada → `ok: false`).
- T-15d: pruebas de la agrupación en `tests/follow-ups-view.test.ts` con una tabla de casos (ayer, hoy, mañana, sin fecha, perdido con fecha pasada, contacto que falta en la lista).
- Prueba manual con `npm run dev` de cada criterio, con capturas en el PR (detalle de cada etapa, confirmación de perdido, reingreso, seguimiento atrasado, completar con próximo, error de nota, base de solo lectura, tablero con columnas plegadas). Solo datos ficticios.
- Revisión visual de Gabriel con la app corriendo.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- Cuatro PR de menos de 400 líneas cada uno (ramas en la tabla de división).
- Antes del merge de cada PR, Gabriel le explica el cambio a Claude. Apunte con los conceptos nuevos: la interfaz que obedece a la regla (botones derivados de `allowedNextStages`), confirmación en el mismo lugar en vez de ventana del sistema, una acción de dos pasos que se envía en una sola llamada, y agrupar en el renderer.

## Decisiones de diseño (aprobadas por Gabriel el 3 dic 2026)

1. **Dónde se mueve de etapa:** en el detalle del contacto, no en el tablero. Así hay un solo lugar con botones de etapa, que ya tiene el contacto cargado y sus errores (riesgo de choque con T-12 mitigado: la etapa vive en `StageSection.tsx`).
2. **Confirmar solo al pasar a perdido.** Es el único movimiento que no se deshace con un clic: un perdido no vuelve a `lead`, solo a `contactado` o `negociando` (T-13). Los demás se revierten con otro botón. La confirmación va en el mismo lugar, sin `confirm()` del navegador (la guía y Electron lo desaconsejan, y bloquea la ventana).
3. **Cliente sin botones** y sin «Convertir» hasta T-20: no se muestra nada que no funcione.
4. **Fecha con `<input type="date">` nativo**, sin librería: Chromium de Electron lo trae, funciona sin internet y entrega `AAAA-MM-DD`, el formato que pide el canal. El calendario que abre sigue el idioma de Windows. Si a Gabriel no le gusta cómo se ve, la alternativa es un campo de texto `AAAA-MM-DD` (más feo de usar) o una librería (requiere aprobación).
5. **Advertencia de salud fija, sin detección automática.** Buscar palabras («lesión», «diabetes») da falsos positivos y una falsa sensación de control; D18 dice que ninguna función guarda datos de salud, y la advertencia lo recuerda en el único campo libre.
6. **Sin arrastrar y soltar en T-15:** necesita librería o bastante código propio y una alternativa con teclado, y moverse desde el detalle ya cumple D21. Gabriel lo quiere, así que pasa a **T-58** (Entrega 2), con la misma regla (`allowedNextStages`) y la confirmación de perdido.
7. **Canal nuevo `followUps:listPending` en T-15c** (solo lectura, en una consulta). La alternativa, llamar a `followUps:listForContact` una vez por contacto, hace cientos de llamadas cada vez que se abre el tablero. **Sin verificador:** solo lee y reutiliza `isFollowUpOverdue`, con la prueba de que da el mismo `overdue` que `listForContact`.
8. **Saltos de línea en la nota:** el campo es de una línea (`<input>`), así que escribir Enter guarda en vez de saltar. Si se pegan saltos de línea, el canal los rechaza con su mensaje. No se limpian en la pantalla para no guardar algo distinto de lo que el coach ve.
9. **Advertencia de salud informativa, no prohibitiva** (Gabriel, 3 dic 2026): el coach tiene libertad de anotar lo que necesite sobre sus clientes, incluido su pasado. La app solo recuerda que los datos de salud tienen protección especial; no bloquea, no detecta y no pide confirmación. D18 sigue pendiente: ninguna función nueva **pide** datos de salud (ningún campo, ayuda ni ejemplo los sugiere).
10. **Sección «Seguimientos» en el MVP** (Gabriel, 3 dic 2026): entra como T-15d, con el canal de T-15c, sin canal nuevo. Los grupos se arman con `today` del canal, no con la fecha de la pantalla.
11. **Historial de etapas:** no se muestra en el MVP (Gabriel, 3 dic 2026).
12. **Clave del tablero:** CDESK-32.

Decisiones de la verificación de T-15b (Gabriel, 3 dic 2026):

13. **Advertencia de salud fuera del campo:** `TextField` muestra la ayuda o el error, nunca los dos. La advertencia va como párrafo propio debajo de la nota, para que se vea siempre, sin cambiar `TextField`, que usan las pantallas de contactos.
14. **Fecha incompleta:** si el campo de fecha tiene una fecha a medio escribir, no se guarda «Sin fecha» en silencio: se muestra un error debajo de la fecha.
15. **Saltos de línea al pegar:** el campo de una línea los quita solo y el coach ve lo que se guarda; se acepta así. Reemplaza el criterio anterior («el canal la rechaza»), que nunca se iba a ver.
16. **Formulario abierto al cambiar de etapa:** la sección se recarga y lo escrito se pierde; se acepta, porque son dos acciones separadas y el caso es raro.
17. **Sin librería para probar componentes de React** por ahora: el doble envío, la promesa rechazada y la recarga se verificaron leyendo el código. Se reconsidera cuando haya más pantallas (sería una dependencia nueva, con aprobación).

Decisiones de T-15c (Gabriel, 3 dic 2026):

18. **T-15c en un solo PR**, con el canal, la barra lateral, el tablero y la columna de la lista. La estimación de «División» quedó corta (el tablero solo pasa de 500 líneas de código); Gabriel acepta el tamaño en esta ocasión.
19. **Columnas plegadas:** se pliegan solo las tarjetas; el título y la cantidad siempre se ven. Lo desplegado se conserva al volver del detalle y vuelve al estado inicial al cambiar de sección. El botón nombra la etapa («Mostrar Perdido»).
20. **Orden dentro de cada columna:** atrasados (el más viejo primero), con fecha (la más cercana primero), sin fecha y, al final, sin seguimiento.
21. **Falla parcial:** si solo falla `followUps:listPending`, el tablero y la lista se ven igual, con un aviso de advertencia (no de error) y «Reintentar».
22. **El canal no devuelve la etapa:** la pantalla la toma de `contacts:list`, para no tener dos fuentes. No recibe entrada, como `contacts:list`; que el renderer no le pase nada se comprueba en los tipos y leyendo `src/main/index.ts`.
23. **Foco y navegación:** al volver del detalle, el foco va a la tarjeta del contacto o, si cambió a una columna plegada o no está, al título del tablero. Pulsar una sección de la barra lateral con un detalle abierto vuelve al tablero o a la lista. Una respuesta vieja nunca pisa a una nueva.

Decisiones de T-15d (Gabriel, 3 dic 2026):

24. **Regla de grupos de «Seguimientos»**, en este orden: etapa `perdido` (de `contacts:list`) → «Perdidos»; `overdue` del canal → «Atrasados»; sin fecha → «Sin fecha»; fecha igual a `today` del canal → «Hoy»; el resto → «Próximos». Dentro de cada grupo, por fecha ascendente.
25. **Caso raro aceptado:** si las dos lecturas no coinciden (por ejemplo, un perdido reingresado entre una y otra), un pendiente con fecha pasada puede aparecer primero en «Próximos» sin «atrasado» hasta la siguiente recarga. Evitarlo obligaría a calcular «atrasado» en la pantalla.
26. **Si fallan los dos canales**, el aviso muestra el mensaje de `contacts:list`.
27. **Filas alineadas** con columnas de ancho fijo, como la tabla de contactos, y «atrasado» en la misma línea que la fecha.
28. **Tamaño de T-15d:** unas 650 líneas, de las cuales unas 265 son pruebas; se acepta.

## Riesgos

- **Botones que no coinciden con la regla:** si la pantalla arma su propia lista, el coach ve un botón que el canal rechaza. Se mitiga con `allowedNextStages` y la prueba de las seis etapas.
- **«Atrasado» u «Hoy» calculados en la pantalla con otra fecha:** el renderer no calcula «hoy»; usa `overdue` y `today` del proceso principal (D20) y ordena comparando las cadenas `AAAA-MM-DD`.
- **Notas con datos de salud:** con la decisión 9, el coach puede escribirlos en la nota. La app no los pide ni los estructura, pero quedan en la base (y en los respaldos). Lo resuelve el criterio del abogado en D18; si dice que no se pueden guardar, hará falta una tarea para revisar las notas existentes.
- **Tablero y dashboard con números distintos:** T-35 debe contar atrasados con la misma regla que `followUps:listPending`. Anotar en T-35.
- **Detalle desactualizado:** si el contacto cambia mientras el detalle está abierto (no hay otra ventana, pero sí doble acción rápida), se muestra lo que devuelve el canal y se recarga ante un error.
- **Tamaño de T-15c:** canal, navegación, tablero y columna de la lista juntos rozan los 400. Plan B en «División».

## Preguntas abiertas

1. Detalles marcados como *suposición* (texto de la advertencia, columnas plegadas, grupo «Perdidos», recarga después de mover, umbrales de tiempo): se confirman en la revisión de cada PR.
