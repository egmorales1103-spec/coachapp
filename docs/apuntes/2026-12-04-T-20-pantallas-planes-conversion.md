# Apuntes — T-20: pantallas de planes y de conversión, con los cobros de la persona

Fecha: 2026-12-04 · PR #44 y #45 (T-20a), #46 (T-20b), #47 y #48 (T-20c) · ficha en [docs/tareas/T-20-pantallas-planes-conversion.md](../tareas/T-20-pantallas-planes-conversion.md)

Aquí solo va lo nuevo. Cómo se arma una pantalla con lógica de vista pura (`*-view.ts`) y componentes delgados, el formulario en el mismo lugar y el foco con teclado están en [T-09](2026-12-01-T-09-pantalla-minima-contactos.md) y [T-15](2026-12-03-T-15-pipeline.md). Los canales de planes, en [T-18](2026-12-04-T-18-reglas-canales-planes.md). La conversión en una transacción, la vista previa y `expectedChargeCount`, en [T-19](2026-12-04-T-19-convertir-a-cliente.md).

## 1. Qué se construyó

- Una sección «Planes» donde el coach crea, edita, desactiva y reactiva sus planes escribiendo el precio en colones.
- En el detalle de cada contacto, una sección «Membresías y cobros» con sus cobros y si están pendientes o vencidos.
- Un botón «Convertir a cliente» que muestra antes cuántos cobros se van a crear y convierte con un clic. Ya no hace falta la consola para nada de esto.

## 2. El flujo: el coach convierte a Ana desde su detalle

1. En «Etapa», Ana está en Lead. `canStartConversion` (con `allowedNextStages(stage, 'conversion')` de T-13) dice que se puede convertir, así que aparece el botón.
2. Al abrir el formulario se piden **a la vez** `listPlans` y `listMembershipsForContact`. De la primera salen los planes **activos** («Mensual · ₡25 000»); de la segunda, `today`, que precarga la fecha de inicio. La pantalla nunca usa `new Date()`.
3. El coach elige «Mensual». Cambió un campo, así que se pide la vista previa: `createPreviewRequests().start()` le da el número 1 a esta pregunta.
4. Antes de que llegue la respuesta, cambia la fecha a 15 sep 2026: se pide otra vista previa con el número 2.
5. Llega la respuesta 1. `isLatest(1)` es falso: se **descarta**. Llega la 2: se muestra «Se crearán 3 cobros:» con la tabla, y el botón dice «Convertir y crear 3 cobros».
6. Al confirmar, la pantalla manda plan, fecha y `expectedChargeCount: 3`, **sacado de la vista previa que se ve**, no de los campos.
7. Si el canal responde `charge-count-changed`, se pide la vista previa otra vez y aparece «La cantidad de cobros cambió. Revisá y confirmá de nuevo.». No se reintenta solo.
8. Si sale bien, aparece «Ahora es cliente.», la etapa pasa a «Cliente» y la sección «Membresías y cobros» se vuelve a montar (su `key` depende de la etapa) y lee los cobros: noviembre, octubre y septiembre, «Vencido», cada uno con el estado que calculó el proceso principal.

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/renderer/src/money/money-input.ts` | `parseColonesInput`: de «25.000» a 2 500 000 céntimos |
| `src/renderer/src/money/money-format.ts`, `Amount.tsx` | `formatMoney` y el componente que pinta `₡25 000` |
| `src/renderer/src/plans/` | Pantalla de planes: lista, formulario y su lógica de vista |
| `src/main/memberships/handlers.ts`, `repository.ts` | Canal `memberships:listForContact`: tres consultas y el estado de cada cobro |
| `src/renderer/src/memberships/memberships-view.ts`, `MembershipsSection.tsx` | Sección «Membresías y cobros», visibilidad por etapa y foco al reintentar |
| `src/renderer/src/memberships/conversion-view.ts`, `ConversionForm.tsx` | Formulario de conversión, vista previa y manejo de errores |
| `src/renderer/src/contacts/StageSection.tsx`, `ContactDetail.tsx` | Botón de conversión, recarga del contacto y la sección nueva |
| `src/renderer/src/App.tsx` y las tres pantallas que montan el detalle | Sección «Planes» y «Ir a Planes» desde el detalle |

## 4. Conceptos nuevos

**Leer un número escrito por una persona.** Lo que escribe el coach es texto, no un número. «25.000» en Costa Rica es veinticinco mil, pero `Number('25.000')` en JavaScript da 25. Por eso `parseColonesInput` no usa `Number` sobre el texto tal cual: quita el «₡», acepta solo dígitos o grupos de tres separados siempre por el mismo signo (espacio, punto o coma) y **rechaza los decimales**. Así «25.000», «25,000» y «25 000» son lo mismo y nunca hay duda. Después multiplica por 100: la base guarda céntimos (D12). La regla general: **validar el formato antes de convertir**, en vez de convertir y esperar que salga bien.

**Comparar dígitos antes de convertir a número.** Un número de JavaScript pierde precisión por encima de `Number.MAX_SAFE_INTEGER`. Si alguien pega 40 dígitos, `Number(...)` daría un valor redondeado que podría pasar la comparación con el máximo. Por eso primero se cuenta la cantidad de dígitos y solo después se convierte.

**El dato se calcula donde está la verdad.** El estado de un cobro (pendiente o vencido) depende de «hoy». Si cada pantalla lo calculara con su propio reloj, la lista de cobros, el dashboard (T-35) y el recordatorio podrían no coincidir. El canal lo calcula una vez con `chargeStatus` y el «hoy» del proceso principal (D20), y además devuelve `today` para que la pantalla lo use sin pedirle la hora a la computadora. Es la misma idea que `overdue` en T-15, ahora con dinero.

**Respuestas que llegan fuera de orden.** Dos preguntas seguidas al proceso principal no siempre vuelven en el orden en que salieron. Si la pantalla mostrara la última que **llega**, podría quedarse con la vista previa de una fecha que el coach ya cambió, y mandar una cantidad equivocada. La solución es un **contador de preguntas**: cada pregunta lleva un número, y solo se muestra la respuesta cuyo número es el último que se envió. Es pequeño (`createPreviewRequests`, diez líneas) y se prueba sin abrir la app.

**Lo que se manda es lo que se vio.** `expectedChargeCount` sale de la vista previa en pantalla, no se recalcula. Si la pantalla calculara su propia cantidad, el control de T-19 dejaría de comparar «lo que vio el coach» con «lo que se va a guardar».

**Leer agrupando en memoria.** `listForContact` hace siempre tres consultas (contacto, membresías con su plan, todos los cobros del contacto) y agrupa los cobros por membresía con un `Map`. Hacer una consulta de cobros por membresía también funcionaría, pero la cantidad de consultas crecería con los datos (el problema «N+1»).

**El foco no puede quedar en el aire.** Cuando un botón desaparece mientras tiene el foco del teclado, el foco cae en el `body` y quien usa teclado o lector de pantalla queda perdido. En «Reintentar» se resolvió moviendo el foco al título de la sección mientras carga, de vuelta a «Reintentar» si falla otra vez, y al nombre del contacto si la sección se oculta.

**Probar fallas sin tocar el código.** Para ver la pantalla con `charge-count-changed` o un error de carga, la prueba de Playwright reemplazó el canal **solo en la copia de la app que corría la prueba** (`ipcMain.removeHandler` y `handle` desde `app.evaluate`). El código del repo no cambia y la falla aparece exactamente cuando se quiere.

## 5. Por qué se hizo así y no de otra forma

- **Colones enteros (decisión 4).** Aceptar céntimos haría ambiguo «25,50» frente a «25.500». Los precios de un coach son enteros.
- **Montos en `src/renderer/` y no en `src/shared/`.** Leer lo que escribe una persona es trabajo de la interfaz; el proceso principal recibe céntimos y los valida con `parseMoney`.
- **Un canal nuevo con verificador (decisión 2).** Mostrar cobros es tocar dinero, aunque solo se lea.
- **Vista previa automática y sin reintento automático (decisiones 9 y 11).** Lo primero ahorra un clic; lo segundo mantiene el control: el coach confirma lo que vio.
- **Sección oculta para quien nunca fue cliente (decisión 12), incluido «perdido».** Un cliente nunca pasa a perdido, así que un perdido nunca tuvo membresía.
- **Cinco PR en lugar de tres.** T-20a y T-20c pasaban de 400 líneas; se separó la lógica pura de la pantalla.

## 6. Qué podría romperse

- **Pagos y anulaciones (T-23):** `listForContact` llama a `chargeStatus` con `paidOn: null, voided: false`. Cuando existan pagos, esa línea tiene que leerlos, o un cobro pagado seguirá saliendo «Vencido».
- **Membresía igual (T-23):** cuando exista el cierre, la conversión debe contar solo las membresías abiertas (nota de T-19).
- **El campo de fecha nativo** muestra el orden del idioma de Windows (`09/15/2026` en inglés), no el de la guía. Funciona, pero puede confundir.
- **Muchos cobros:** con un inicio muy viejo, la tabla de la vista previa es larga y el botón queda al final.
- **Septiembre sale «sept»** («15 sept 2026»), porque es lo que da `Intl` en es-CR. Si se cambia, se cambia en un solo lugar (`formatCreatedOn`) y afecta a toda la app.
- **Pruebas lentas en CI:** las de la migración 3 crean una base en disco por prueba y en el Windows de GitHub rozan el límite de 5 s (falló una vez en el PR #47). Queda T-61.

## 7. Tres preguntas de autoevaluación

1. El coach escribe «25.5» como precio de un plan. ¿Qué pasa y por qué la app no lo guarda como ₡25,50?
2. El coach cambia rápido la fecha de inicio del 15 de septiembre al 20 de diciembre. La respuesta de septiembre (3 cobros) llega **después** que la de diciembre (0 cobros). ¿Qué muestra la pantalla y cuántos cobros manda al confirmar?
3. ¿Por qué la pantalla de membresías no calcula si un cobro está vencido comparando su fecha límite con `new Date()`?

### Respuestas

1. Se rechaza con «Escribí el precio en colones, sin céntimos (por ejemplo, 25 000).» sin llamar al canal. «25.5» no son grupos de tres dígitos, y los decimales no se aceptan porque harían ambiguo si el punto separa miles o céntimos.
2. Muestra la de diciembre: «Todavía no se crea ningún cobro…», y manda `expectedChargeCount: 0`. La respuesta de septiembre llega con un número de pregunta viejo y `isLatest` la descarta.
3. Porque «hoy» lo define el proceso principal (D20), igual para todas las pantallas, el dashboard y los cobros. Si cada pantalla usara su reloj, podrían mostrar estados distintos para el mismo cobro; además, el estado necesitará pagos y anulaciones (T-23), que solo conoce la base.
