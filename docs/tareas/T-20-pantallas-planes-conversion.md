# Ficha de tarea — T-20: pantallas de planes y de conversión, con los cobros de la persona

Estado: **aprobada (4 dic 2026): decisiones 1 a 12 como se propusieron** · CRM: CD-T-20 en `docs/plan_crm.json` · Entrega 1 · Tamaño M (una sesión, en tres PR) · Verificador independiente: **sí en T-20b** (decisión 2); no en T-20a ni T-20c · Revisión humana: **sí** (muestra y pide montos)

## Objetivo

Que el coach pueda, desde la app y sin la consola:

1. **Administrar sus planes:** verlos, crearlos, editar nombre y precio, desactivarlos y reactivarlos (canales de T-18).
2. **Convertir a un contacto en cliente** desde su detalle: elegir un plan activo y una fecha de inicio, ver antes cuántos cobros se crearán y cuáles, y confirmar (canales de T-19).
3. **Ver las membresías y los cobros de la persona** en su detalle, con su estado (pendiente o vencido; pagado y anulado llegan con T-23).

## Depende de

- T-12 integrada: detalle del contacto, formularios y componentes base.
- T-15 integrada: sección de etapa (`StageSection`) y navegación lateral.
- T-18 y T-19 integradas: canales `plans:*`, `memberships:previewConversion` y `memberships:convert`.
- Guía visual (`docs/diseno.md`): estados de cobro con texto e ícono (sección 3) y formato de montos y fechas (sección 9).
- Le siguen T-21 (conjunto ficticio), T-28 (pantalla de cobros) y T-31 (pantalla de la membresía).

## Punto de entrada

- Navegación en `src/renderer/src/App.tsx` (sección nueva «Planes»).
- Carpeta nueva `src/renderer/src/plans/` (pantalla de planes) y `src/renderer/src/memberships/` (conversión y sección de membresías), con el estilo de `src/renderer/src/contacts/`: lógica de vista pura en archivos `*-view.ts` probados con Vitest y componentes React delgados.
- Detalle del contacto: `src/renderer/src/contacts/ContactDetail.tsx` y `StageSection.tsx`.
- Canal de lectura nuevo (T-20b) en `src/main/memberships/`, `src/shared/ipc.ts`, `src/main/index.ts` y `src/preload/index.ts`.
- Pruebas: `tests/plans-view.test.ts`, `tests/money-input.test.ts`, `tests/memberships-list-handlers.test.ts`, `tests/conversion-view.test.ts`.

## División

| PR | Rama | Contenido |
|---|---|---|
| T-20a | `feat/pantalla-planes` | Sección «Planes» en la navegación: lista, crear, editar, desactivar y reactivar. Función para leer colones escritos por el coach (decisión 4) y función para mostrar montos (decisión 5). Solo canales existentes |
| T-20b | `feat/membresias-del-contacto` | Canal de lectura `memberships:listForContact` y sección «Membresías y cobros» en el detalle del contacto |
| T-20c | `feat/convertir-cliente-pantalla` | «Convertir a cliente» en el detalle: plan, fecha de inicio, vista previa y confirmación |

Cada parte sale de `main` después de integrar la anterior. T-20a y T-20c no tocan `src/main/` ni `src/preload/`. Estimado: unas 350 líneas T-20a, unas 300 T-20b y unas 350 T-20c, sin contar pruebas.

## Alcance

### T-20a: planes

- **Sección «Planes»** en la navegación lateral, después de «Seguimientos», con un ícono de Lucide que ya esté en el proyecto o se agregue igual que los demás (por ejemplo `tag`).
- **Lista** con nombre, precio mensual (formato de la guía: `₡25 000`) y estado: los activos primero; los desactivados con la etiqueta «Desactivado» y la fecha. El orden lo da el canal.
- **Sin planes:** estado vacío «Todavía no hay planes» con el botón «Crear plan».
- **Crear y editar** en un formulario en el mismo lugar (como el contacto en T-12): nombre (máx. 60, con `maxLength`) y «Precio mensual (₡)». Los errores del canal se muestran junto a su campo; `duplicate-plan-name` junto al nombre.
- **Aviso al editar el precio** de un plan: «Las membresías que ya existen conservan su precio.» (D7).
- **Desactivar y reactivar** con un botón por fila, sin confirmación (se deshace con el otro botón; decisión 6). Ayuda junto a un desactivado: «No aparece al convertir a cliente.».
- No se borran planes (T-18, decisión 1): no hay botón de borrar.

### T-20b: membresías y cobros de la persona

- **Canal nuevo `memberships:listForContact`** (`{ contactId }`), solo lectura. Devuelve `{ today, memberships }`: cada membresía con el nombre de su plan, inicio, día, precio y sus cobros (periodo, fecha límite, monto y **estado**). El estado lo calcula el proceso principal con `chargeStatus` y «hoy» (D20); la pantalla no calcula fechas. Hoy solo puede dar «pendiente» o «vencido», porque pagos y anulaciones llegan en T-23.
- **Sección «Membresías y cobros»** en el detalle del contacto, debajo de «Etapa»:
  - Por membresía: nombre del plan, precio (`₡25 000 al mes`), «Desde 15 sep 2026», «Vence el día 15».
  - Tabla de cobros del más nuevo al más viejo: mes («Noviembre 2026»), fecha límite («15 nov 2026»), monto y estado con texto e ícono de la guía (`clock-3` Pendiente, `circle-alert` Vencido).
  - Sin membresías: la sección no se muestra si el contacto no es ni fue cliente; si no, «Sin membresías».
  - Membresía sin cobros todavía (inicio futuro): «Todavía no tiene cobros. El primero se genera 7 días antes de su fecha límite.».
- Error al leer: aviso con «Reintentar», sin montos a medias.

### T-20c: convertir a cliente

- En `StageSection`, para lead, contactado y negociando, un botón **«Convertir a cliente»** (separado de los botones de mover). No aparece para cliente, ex cliente ni perdido.
- Abre en el mismo lugar un formulario:
  - **Plan:** `SelectField` con solo los planes **activos**, cada uno con su precio («Mensual · ₡25 000»). Sin planes activos: «No hay planes activos.» con el botón «Ir a Planes».
  - **Fecha de inicio:** `<input type="date">` (T-15, decisión 4), **precargada con hoy** (decisión 8).
  - **Vista previa automática** al elegir plan y fecha (decisión 9): «Se crearán 3 cobros:» y la lista (mes, fecha límite, monto). Con 0: «Todavía no se crea ningún cobro; el primero se genera el 13 dic 2026.» (fecha límite − 7). Con más de 12: aviso en color aviso «Se crearán 24 cobros de una vez, desde sep 2024.» (decisión 10).
  - Botón **«Convertir y crear 3 cobros»** (o «Convertir a cliente» si son 0), desactivado mientras no haya vista previa válida o mientras se guarda. Manda `expectedChargeCount` con la cantidad **mostrada**.
  - **«Cancelar»** descarta sin preguntar.
- Al convertir: la etapa pasa a «Cliente», se cierra el formulario, aparece «Ahora es cliente.» y la sección «Membresías y cobros» se recarga.
- **`charge-count-changed`:** se pide la vista previa otra vez, se muestra la lista nueva con el aviso «La cantidad de cobros cambió. Revisá y confirmá de nuevo.» y **no** se reintenta solo (decisión 11).
- Otros errores (`plan-inactive`, `duplicate-membership`, `stage-unchanged`, `conversion-failed`): su mensaje en un aviso; con `stage-unchanged` o `contact-not-found` se recarga el contacto.

No entra (ninguna parte):

- Pagar, anular o cerrar (T-26 a T-29), editar el día (T-30), la pantalla general de cobros (T-28), el recordatorio (T-33).
- Segunda membresía para alguien que ya es cliente (T-19, decisión 6).
- Convertir desde la tarjeta del pipeline (decisión 7).
- Céntimos en el precio de un plan (decisión 4).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen.
- Textos de la interfaz en español; ningún dato personal en logs.
- Todo se puede hacer con teclado: el foco va al primer campo al abrir un formulario y vuelve al botón que lo abrió al cancelar.

### T-20a

Caso normal
- Crear «Mensual» con «25 000»: aparece en la lista como «Mensual · ₡25 000 · Activo»; se guardó con `amountCents` 2 500 000 y `currency` CRC.
- «25000», «25 000», «25.000» y «₡25 000» se leen como 25 000 colones (decisión 4).
- Editar el precio muestra el aviso de D7; desactivar mueve el plan al final con «Desactivado · 4 dic 2026»; reactivar lo devuelve.

Dato inválido o faltante
- Nombre vacío o repetido («MENSUAL» con «Mensual» existente): el mensaje del canal junto al nombre, no se cierra el formulario.
- Precio vacío, «0», «-5», «abc», «25,50», «25.5» o «1.0000»: «Escribí el precio en colones, sin céntimos (por ejemplo, 25 000).» sin llamar al canal.
- Precio absurdo (más dígitos que `MAX_AMOUNT_CENTS` / 100): error claro sin llamar al canal.

Falla
- Base de solo lectura al guardar: aviso con el mensaje del canal; el formulario conserva lo escrito.
- Error al cargar la lista: aviso con «Reintentar», sin lista a medias.

### T-20b

Caso normal
- Ana, convertida con inicio 15 sep 2026 y hoy 4 dic 2026: una membresía «Mensual · ₡25 000 al mes · Desde 15 sep 2026 · Vence el día 15» y tres cobros: noviembre, octubre y septiembre, los tres «Vencido».
- Con inicio 10 dic 2026: un cobro de diciembre «Pendiente».
- El canal devuelve el mismo estado que daría `chargeStatus` con el mismo «hoy» (prueba con reloj fijo, incluido el día exacto de la fecha límite: «Pendiente»; el día siguiente: «Vencido»).

Dato inválido o faltante
- `contactId` que no es entero positivo: «identificador no válido»; que no existe: «contacto no encontrado».
- Lead sin membresías: `memberships: []` y la sección no se muestra.

Falla
- Base cerrada o bloqueada al leer: `ok: false` con mensaje claro; la pantalla muestra el aviso con «Reintentar» y ningún monto.

### T-20c

Caso normal
- Lead + «Mensual» + inicio 2026-09-15: la vista previa dice «Se crearán 3 cobros» con septiembre, octubre y noviembre; al confirmar, Ana pasa a «Cliente» y la sección muestra los 3 cobros.
- Inicio hoy: 1 cobro. Inicio 2026-12-20: «Todavía no se crea ningún cobro; el primero se genera el 13 dic 2026.» y el botón dice «Convertir a cliente».
- Inicio 2024-09-15: aviso de más de 12 cobros.

Dato inválido o faltante
- Sin plan o sin fecha: no hay vista previa y el botón queda desactivado con el motivo a la vista.
- Sin planes activos: «No hay planes activos.» con «Ir a Planes».
- `charge-count-changed` (simulado en la prueba con un «hoy» distinto entre vista previa y conversión): se muestra la lista nueva y el aviso; no se guarda nada hasta confirmar de nuevo.

Falla
- `conversion-failed`: aviso con el mensaje; el contacto sigue en su etapa y el formulario conserva plan y fecha.
- Doble clic en «Convertir»: una sola llamada al canal (como `isMovingRef` en `StageSection`).

## Verificación

- `npm run verificar` con la salida real en cada PR.
- Pruebas de la lógica de vista (`*-view.ts`) y de la lectura de colones con tabla de entradas.
- Prueba de punta a punta con Playwright (fuera del repo, carpeta de datos temporal, datos ficticios), como en T-15 y T-19: crear un plan, convertir un lead con inicio pasado y ver los cobros en el detalle; con captura de pantalla de cada parte.
- T-20b con verificador independiente si se aprueba la decisión 2.

## Entrega

- Por cada PR: resumen, archivos tocados, salida real de los comandos y capturas.
- Antes del merge de cada parte, Gabriel le explica el cambio a Claude. Apunte al cerrar T-20 con lo nuevo (leer montos escritos por una persona, estado calculado en el proceso principal, vista previa que se vuelve a pedir).

## Decisiones de diseño (aprobadas por Gabriel el 4 dic 2026, tal como se recomendaron)

1. **Tres PR** (T-20a planes, T-20b membresías y cobros, T-20c conversión), como T-15. Las tres juntas pasarían de 1000 líneas con pruebas. T-20b va antes de T-20c para que, al convertir, el coach vea enseguida los cobros creados.
2. **Canal de lectura nuevo con verificador.** «Con los cobros de la persona» necesita leer membresías y cobros, y no existe canal para eso. Recomendado: `memberships:listForContact` en T-20b, **con verificador independiente**, porque muestra montos y estados de cobro (regla del plan: «sí en toda operación que toca dinero»). T-15c agregó un canal de lectura sin verificador, pero no mostraba dinero.
3. **El estado del cobro lo calcula el proceso principal** con `chargeStatus` y «hoy» (D20), igual que `overdue` en T-15. Así la pantalla, el dashboard (T-35) y los cobros (T-28) no pueden calcular distinto.
4. **Precio en colones enteros, sin céntimos.** El coach escribe colones; la pantalla multiplica por 100. Se aceptan dígitos con separadores de miles (espacio, punto o coma) solo si agrupan de a tres («25 000», «25.000», «25,000»), y el «₡» opcional. Se rechazan decimales («25,50») porque en Costa Rica «25.000» y «25,000» suelen significar veinticinco mil, y aceptar céntimos haría ambiguo «25,50» frente a «25.500». Los precios de un coach son colones enteros. Si algún día hacen falta céntimos, se agrega como otra tarea.
5. **Formato de montos** con `Intl.NumberFormat("es-CR", { style: "currency", currency: "CRC" })`, como dice la guía; **sin mostrar «,00»** cuando el monto es entero (lo será siempre con la decisión 4). La guía pide los céntimos en `texto-3`; se aplica solo cuando no son cero.
6. **Desactivar sin confirmación.** Se deshace con «Reactivar» y no toca membresías ni cobros. Mismo criterio que mover de etapa en T-15 (decisión 2).
7. **Convertir solo desde el detalle del contacto,** no desde la tarjeta del pipeline. Un solo lugar, con espacio para la vista previa; desde el pipeline se llega al detalle con un clic.
8. **Fecha de inicio precargada con hoy.** Es el caso más común. La pantalla la toma de `today` que devuelve el canal de T-20b (no calcula «hoy» por su cuenta).
9. **Vista previa automática** al cambiar plan o fecha, sin botón «Ver vista previa». Si llegan respuestas fuera de orden (cambios rápidos de fecha), se muestra solo la de la última pregunta.
10. **Aviso con más de 12 cobros** (un año). Responde al riesgo de T-19 («una fecha muy vieja crea muchos cobros de una vez») sin prohibir nada (T-19, decisión 8).
11. **Con `charge-count-changed` no se reintenta solo:** se muestra la lista nueva y el coach confirma otra vez. Reintentar solo anularía el control de T-19 (decisión 5).
12. **Sección «Membresías y cobros» oculta para quien nunca fue cliente** (lead, contactado o negociando sin membresías), para no llenar el detalle de un lead con una sección vacía.

## Riesgos

- **Leer mal el precio:** «25.000» como 25 colones dejaría un plan de ₡25. Lo cubre la tabla de pruebas de la decisión 4 y la vista del plan guardado (`₡25 000`) en la lista.
- **Vista previa vieja:** si la pantalla manda una cantidad que no mostró, el control de T-19 deja de servir. La prueba de T-20c revisa que `expectedChargeCount` sea la cantidad de la lista visible.
- **Muchos cobros en la tabla** (inicio en 2000: 324 filas): se muestran todos; un coach real no tendrá tantos. Si molesta, se pagina en T-31.
- **Estados nuevos en T-23:** la tabla ya usa la guía para los cuatro estados, aunque hoy solo salgan dos.
- **Tamaño:** si T-20a pasa de 400 líneas sin pruebas, la función de colones y el formato de montos salen en un PR previo.
