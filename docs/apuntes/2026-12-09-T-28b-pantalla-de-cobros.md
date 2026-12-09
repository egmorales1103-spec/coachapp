# Apuntes — T-28b: la pantalla de cobros

Fecha: 2026-12-09 · PR #66 (pantalla de solo lectura) y PR #67 (acciones), integrados el 9 dic 2026 · ficha en [docs/tareas/T-28-pantalla-de-cobros.md](../tareas/T-28-pantalla-de-cobros.md)

Aquí solo va lo nuevo. El canal `charges:list` y el total calculado en el proceso principal, en T-28a. Las reglas de pago y anulación, los códigos de error y por qué el motivo cuenta caracteres, en [T-26](2026-12-08-T-26-registrar-pago.md) y [T-27](2026-12-08-T-27-anular-pagos-y-cobros.md). Los componentes base (`Table`, `Tag`, `Notice`, `EmptyState`, `TextField`) y `Amount`, en los apuntes de la guía visual y de la pantalla de planes.

## 1. Qué se construyó

- Una sección «Cobros» donde el coach ve los cobros de todos sus clientes, filtrados por estado («Por cobrar» al abrir), con la cantidad y el total del filtro.
- Desde cada fila puede registrar un pago, anular un pago, anular un cobro o deshacer una anulación, con un formulario corto en la misma fila y un mensaje claro si algo sale mal.
- Se entregó en dos partes: primero la pantalla que solo mira (PR #66) y después las acciones (PR #67), para que cada revisión fuera de tamaño razonable.

## 2. El flujo: el coach registra el pago de un cobro vencido

1. El coach toca «Cobros» en el menú. `ChargesScreen` nace con el filtro «Por cobrar» y pide la lista con `window.api.listCharges({ filter: 'por-cobrar' })`. Mientras espera muestra «Cargando…».
2. Llega `{ today, charges, count, totalCents, currency }`. La pantalla escribe «12 cobros · ₡315 000» con `chargesSummaryLabel`: no suma nada, usa lo que dijo el canal.
3. El coach toca «Registrar pago» en la fila de enero. `ChargesScreen` guarda `{ chargeId, kind: 'pay' }` y debajo de esa fila aparece `ChargeActionPanel` con el foco en el campo de fecha.
4. La fecha viene con `list.today` (la fecha local que calculó el proceso principal). Si el coach elige una futura, `paidOnError` muestra el mensaje y el botón queda desactivado.
5. Toca «Registrar el pago». El panel revisa el candado (`isSendingRef`), lo cierra, pone el botón en «Registrando…» y llama a `window.api.payCharge`.
6. Si sale bien, el panel avisa a la pantalla con `onSucceeded('Pago registrado.')`. La pantalla cierra el panel, muestra el aviso, manda el foco al título y **vuelve a pedir la lista** sin pasar por «Cargando…».
7. La lista nueva trae 11 cobros por ₡290 000 y la fila de enero ya no está.
8. Si sale mal (por ejemplo `charge-already-paid`), el panel muestra el mensaje del canal, avisa con `onFailed` y la pantalla también recarga. Si al recargar el cobro ya no admite esa acción, el panel se cierra solo y el mensaje pasa a un aviso de la pantalla.

## 3. Archivos tocados y qué hace cada uno

PR #66 (solo lectura):

| Archivo | Qué hace |
|---|---|
| `src/renderer/src/charges/ChargesScreen.tsx` | Filtros, tabla, carga, error con «Reintentar», estado vacío, contador de peticiones, escucha de `onGenerationReport` y paso al detalle del contacto |
| `src/renderer/src/charges/charges-view.ts` | Funciones puras: textos de filtros, resumen «N cobros · total», estado vacío por filtro, «Pagado el …», mensaje de error de carga |
| `src/renderer/src/charges/ChargesScreen.module.css` | Estilos propios: filtros en forma de píldora, enlace del contacto, marca de membresía cerrada, texto oculto |
| `src/renderer/src/App.tsx` | La entrada «Cobros» del menú y su pantalla |
| `src/renderer/src/assets/icons/lucide-icons.tsx` | El ícono `wallet`, que la guía de diseño lista pero aún no estaba en la app |
| `tests/charges-view.test.ts` | Pruebas de esas funciones puras |

PR #67 (acciones):

| Archivo | Qué hace |
|---|---|
| `src/renderer/src/charges/ChargeActionPanel.tsx` | El formulario de la fila: fecha o motivo, candado contra doble envío, llamada al canal y reparto de errores |
| `src/renderer/src/charges/charges-view.ts` | Se le suman: acciones por estado (`chargeActionsFor`), textos de cada botón, `paidOnError`, `reasonError`, contador del motivo, `actionErrorView`, `isActionAvailable` |
| `src/renderer/src/charges/ChargesScreen.tsx` | Columna «Acciones», panel abierto por fila, recarga tras cada acción y cierre del panel si el dato cambió |
| `src/renderer/src/charges/ChargesScreen.module.css` | Estilos del panel y del contador |
| `tests/charges-view.test.ts` | Pruebas de acciones, fecha, motivo y errores |

El ícono `wallet` salió del alcance de la ficha (que solo tocaba `charges/` y `App.tsx`); Gabriel lo aceptó. Su trazado se escribió de memoria del conjunto Lucide.

## 4. Conceptos nuevos

**Contador de peticiones.** Si el coach cambia de filtro rápido, salen dos pedidos y no hay garantía de que lleguen en orden: la respuesta lenta del filtro viejo podría pisar a la del nuevo. Cada pedido toma un número (`++requestCountRef.current`) y, al llegar la respuesta, solo se usa si su número sigue siendo el último. Es una forma barata de decir «ignorá lo que ya no te sirve».

**Recarga silenciosa y recarga normal.** `loadCharges(false)` pone «Cargando…» y esconde la lista: se usa al cambiar de filtro o al tocar «Reintentar». `loadCharges(true)` deja la lista a la vista mientras pide la nueva: se usa tras una acción o cuando llega el evento de generación, para que la tabla no parpadee. Pero si la silenciosa **falla**, la lista se reemplaza por el error: nunca se muestra una lista vieja como si fuera actual ni un total a medias.

**Ref como candado contra el doble envío.** Poner el botón en «cargando» con `useState` no alcanza para un doble clic muy rápido: el estado se actualiza en el siguiente dibujo, y dos clics pueden entrar antes. Un `useRef` cambia en el acto, sin esperar. El panel mira `isSendingRef.current` y sale si ya hay un envío; además desactiva el botón para que el coach lo vea. El ref protege, el botón avisa.

**`[...texto].length` frente a `.length`.** Con `.length`, un emoji cuenta como 2. El contador de la pantalla cuenta caracteres como lo hace la regla del proceso principal (visto en T-27); si no, la pantalla rechazaría o aceptaría motivos distinto que el canal. Aquí hay una prueba con 200 emojis que tiene que pasar.

**Suscripción con limpieza en `useEffect`.** `window.api.onGenerationReport(listener)` devuelve una función que deja de escuchar. El efecto la devuelve como limpieza: React la llama al desmontar la pantalla. Sin eso, cada vez que el coach entrara a «Cobros» quedaría un oyente más vivo y cada evento dispararía varias recargas de una pantalla que ya no existe.

**`fieldset` con `legend` oculto y `aria-pressed`.** Cinco botones que funcionan como filtros son un grupo con nombre. Un `fieldset` con un `legend` oculto visualmente (pero leído por el lector de pantalla) lo dice sin dibujar nada, y `aria-pressed` indica cuál está elegido. Se probó primero `role="group"` en un `div`, pero el linter pide el elemento semántico.

**Cerrar el panel cuando el dato cambió por debajo.** El panel abierto describe una acción sobre un cobro *tal como estaba*. Si al recargar el cobro ya está pagado, la acción «registrar pago» ya no existe. Un efecto compara la lista nueva con el panel abierto (`isActionAvailable`) y, si no coinciden, lo cierra y deja el mensaje del canal en un aviso de la pantalla. Así no queda un formulario apuntando a algo que ya no se puede hacer.

## 5. Por qué se hizo así y no de otra forma

- **Formulario en la fila y no `confirm()` ni modal.** Es lo que decidió la ficha (decisión 5): un modal es un componente nuevo que diseñar y hacer accesible, y `confirm()` del navegador no se puede estilizar ni probar bien.
- **La fecha por defecto es `list.today`.** Ya viene en fecha local desde el proceso principal; calcularla otra vez en la pantalla era código duplicado y una oportunidad de error con UTC. Se había escrito una `localTodayIso` y se borró por quedar sin uso.
- **Volver a pedir la lista, no editarla a mano.** Después de pagar, el filtro, la cantidad y el total cambian a la vez. Pedirlos otra vez al proceso principal garantiza que la pantalla y el dashboard futuro (T-35) digan lo mismo.
- **Sin `maxLength` en el campo del motivo.** Con el tope puesto, el navegador cortaría el texto y nunca se vería el error ni el contador en rojo.
- **Dos PR.** La pantalla ya rondaba las 700 líneas con todo. Primero lo que solo lee, luego lo que escribe; cada rama pasó `npm run verificar` sola. La parte 2 sigue por encima de las 400 líneas sin pruebas; se aceptó.

## 6. Qué podría romperse y qué no se verificó

**Qué podría romperse**
- Que alguien cambie la recarga silenciosa por una normal tras cada acción: la tabla parpadearía y el foco se perdería.
- Que alguien quite el contador de peticiones «porque el canal es rápido»: un filtro lento volvería a pisar al nuevo, y solo se notaría con muchos cobros.
- Que se saque la limpieza del `useEffect` del evento: recargas duplicadas y fugas de memoria.
- Que el texto de «qué pasa» de un botón cambie en el código pero no en la prueba, o al revés: la prueba compara los textos exactos de la ficha.
- Que la pantalla muestre `reason-invalid` sin su mensaje: el coach vería un error sin explicación.

**Lo que NO se verificó**
- **Cambio de día real con la app abierta.** No se puede mover el reloj del proceso principal. Se verificó que el evento `charges:generationReport`, enviado a mano, dispara la recarga y que al salir de la sección deja de escuchar. Que un pendiente pase a vencido a medianoche depende de T-25.
- **Archivo bloqueado o disco lleno al pagar o anular desde la pantalla.** Solo se probó que un error de regla y una excepción del canal se muestran con mensaje. El caso de disco lleno quedó cubierto por las pruebas del canal (T-26 y T-27), no por la pantalla.
- **Teclado y lector de pantalla.** Se comprobó que el foco llega al campo al abrir el panel y al título tras una acción; no se recorrió la pantalla solo con teclado ni con un lector.
- **El ícono `wallet`.** Su trazado se escribió de memoria. Se ve bien en la captura, pero conviene compararlo con el original de `lucide-static`.
- Una de las comprobaciones del script («anulado solo ofrece Deshacer anulación») falló por contar como botón el nombre del contacto, y no se volvió a correr corregida; en las capturas la fila anulada muestra solo ese botón.

## 7. Tres preguntas de autoevaluación

1. El coach cambia de «Por cobrar» a «Pagados» y enseguida a «Anulados». La respuesta de «Pagados» llega después que la de «Anulados». ¿Qué ve el coach y qué mecanismo lo garantiza?
2. El coach abre «Registrar pago» en una fila y, mientras tanto, llega el evento de generación y la recarga silenciosa trae ese cobro ya pagado (se pagó desde otra parte). ¿Qué pasa con el panel y con el mensaje?
3. ¿Por qué el candado contra el doble clic es un `useRef` y no solo un `useState`?

### Respuestas

1. Ve «Anulados». Cada pedido toma un número con `++requestCountRef.current`; al llegar la respuesta de «Pagados» su número ya no es el último, así que se descarta y no pisa la lista de «Anulados».
2. El efecto que compara el panel con la lista nueva ve que `isActionAvailable` da falso para ese cobro y esa acción: cierra el panel. Si había un mensaje de error guardado de un intento anterior, aparece como aviso de la pantalla; si no, simplemente se cierra.
3. Porque `setState` no cambia el valor hasta el siguiente dibujo: dos clics muy seguidos pueden leer ambos «no estoy enviando». El `useRef` cambia en el momento, así que el segundo clic ya ve el candado cerrado. El estado queda para mostrar el botón desactivado.
