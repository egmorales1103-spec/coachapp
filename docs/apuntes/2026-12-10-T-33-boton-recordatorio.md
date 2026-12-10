# Apunte — T-33: botón «Recordar por WhatsApp»

## 1. Qué se construyó

Cada cobro pendiente o vencido tiene un botón para recordarlo por WhatsApp.
Si no se puede, el botón está apagado y dice por qué.
Después avisa que se intentó abrir WhatsApp, sin afirmar que se envió.

## 2. El flujo

1. El coach aprieta el botón de una fila.
2. El botón se apaga y dice «Abriendo…».
3. La pantalla llama a `window.api.openReminder` con el id del cobro (canal de T-32).
4. Debajo de esa fila aparece el aviso de éxito o el mensaje de error del canal.
5. La lista no se vuelve a pedir, porque no cambió ningún dato.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/renderer/src/charges/charges-view.ts` | Textos, si hay botón y por qué está apagado, y una sola llamada por fila |
| `src/renderer/src/charges/ChargesScreen.tsx` | El botón, el motivo y el aviso bajo la fila |
| `src/renderer/src/charges/ChargesScreen.module.css` | El texto del botón se parte en dos líneas |
| `tests/charges-view.test.ts` | Estados, motivos, errores y doble clic |

## 4. Conceptos nuevos

**La pantalla que se mueve bajo el cursor.** Si algo aparece o desaparece arriba de un botón, todo lo
de abajo se corre. En un doble clic, el segundo cae en otro botón. En la primera versión abría
«Registrar pago» de la fila siguiente.

**`event.detail`.** En un clic, dice cuántos clics seguidos van: 1 el primero, 2 el segundo de un doble
clic, 0 si se activó con el teclado. Ignorar los mayores que 1 evita abrir dos chats cuando la primera
apertura termina antes del segundo clic (en T-22 tardó menos de 0,1 s).

**Un hijo que no ensancha la columna.** Con `width: 0` y `min-width: 100%`, el contenedor no pide ancho
al calcular la tabla, pero después ocupa todo el que haya. Así el botón largo se adapta a la columna.

## 5. Por qué así

- El aviso va bajo la fila y no arriba de la pantalla: se ve aunque la lista esté desplazada y no mueve
  el botón.
- Se usan dos registros de «abriendo»: un `ref`, que cambia al instante y frena la segunda llamada, y un
  estado, que hace que React vuelva a dibujar.
- Si hay botón lo decide `reminder_blocked_by`, que ya calculó el proceso principal; la pantalla no
  repite la regla.

## 6. Qué podría romperse

- Como la lista no se recarga, un cobro pagado desde otro lado sigue mostrando el botón hasta cambiar de
  filtro. El canal lo rechaza.
- Las pruebas no dibujan la pantalla: el doble clic real y el ancho de la tabla solo se ven a mano.
- La tabla ya era unos píxeles más ancha que la tarjeta con la ventana por defecto, antes de esta tarea.

## 7. Autoevaluación

1. ¿Por qué no alcanza con apagar el botón mientras se abre?
2. ¿Por qué el aviso de éxito no dice «mensaje enviado»?
3. ¿Qué pasaría si `openReminderOnce` no borrara el id en `finally`?

**Respuestas.** 1: si la apertura termina antes del segundo clic, el botón ya está activo otra vez. 2: la
app solo sabe que pidió abrir el enlace. 3: después de un error, esa fila no podría volver a intentarlo.
