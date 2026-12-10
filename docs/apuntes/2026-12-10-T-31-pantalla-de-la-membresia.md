# T-31: pantalla de la membresía

## 1. Qué se construyó

Desde el detalle de un contacto se puede cambiar el día de cobro de una membresía o cerrarla.
Antes de guardar, la pantalla muestra qué va a pasar. Cada membresía dice cuánto se debe.
Un cliente sin membresías activas puede pasar a ex cliente desde el mismo lugar.

## 2. El flujo: cerrar una membresía

1. El coach toca «Cerrar membresía». Se abre un panel dentro de la tarjeta con la fecha de hoy.
2. «Ver efecto» pide una vista previa al proceso principal. No guarda nada.
3. El panel muestra los cobros que se van a generar, los posteriores al cierre y dos deudas: la
   que hay hasta el cierre y la de los posteriores que no se marcaron para anular.
4. Si marca un posterior para anularlo, tiene que escribir el motivo y «Confirmar» pasa al estilo
   de peligro.
5. «Confirmar» manda la fecha, lo marcado y la lista de posteriores que vio.
6. El proceso principal compara esa lista con la actual. Si cambió, no guarda y la pantalla pide
   la vista previa de nuevo.
7. Si coincide, cierra todo en una sola transacción. La pantalla vuelve a pedir las membresías y,
   si el contacto pasó a ex cliente, actualiza su etapa.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `memberships/MembershipsSection.tsx` | Lista las membresías; cada tarjeta muestra deuda y botones, y recuerda qué panel está abierto |
| `memberships/DayChangePanel.tsx` | Formulario para cambiar el día |
| `memberships/ClosingPanel.tsx` | Formulario para cerrar, con la vista previa |
| `memberships/FormerClientAction.tsx` | Botón «Pasar a ex cliente» y su resultado |
| `memberships/membership-day-view.ts` | Reglas y textos del cambio de día, sin React |
| `memberships/membership-closing-view.ts` | Deudas, validación, textos y errores del cierre, sin React |
| `memberships/memberships-view.ts` | Se agregó la regla de qué botones bloquear mientras se guarda |
| `contacts/ContactDetail.tsx` | Decide cuándo las secciones se vuelven a cargar |
| `contacts/stage-view.ts` | Texto de ayuda de la etapa «cliente» |

Las rutas son relativas a `src/renderer/src/`.

## 4. Conceptos nuevos

**La `key` de React como orden de «empezar de cero».** Si la `key` de un componente cambia, React
lo destruye y crea otro, con el estado vacío. La sección de membresías usaba la etapa como `key`:
servía para recargar después de convertir a alguien en cliente. Pero al cerrar con «Pasar a ex
cliente» la etapa también cambia, y la sección se habría reiniciado, perdiendo el aviso de lo que
acababa de pasar. Ahora la `key` es un contador que solo sube cuando el cambio viene de la sección
de etapa.

**Vista previa y confirmación con lo que se vio.** Entre mirar y confirmar los datos pueden
cambiar. Por eso la confirmación incluye lo que el coach vio (la cantidad de cobros o sus id). El
proceso principal lo compara dentro de la misma transacción que guarda.

**Estado derivado.** La tarjeta no guarda «tengo el panel abierto». Lo calcula: hay panel abierto
solo si la sección lo pidió **y** la membresía sigue activa. Así un panel no puede sobrevivir a una
membresía cerrada.

**Envío implícito de un formulario.** Al apretar Enter en un campo, el navegador «hace clic» en el
primer botón de envío del formulario, aunque la persona no lo haya pedido. En este panel ese botón
es «Ver efecto», que recalculaba la vista previa y borraba las casillas; después «Confirmar» cerraba
sin anular nada. Ahora la vista previa cancela el Enter con `preventDefault`. En la fecha, Enter
sigue pidiendo la vista previa.

**Subir el estado.** «Solo un panel a la vez» es una regla entre tarjetas, así que la variable vive
en la sección, que es la que las ve a todas.

## 5. Por qué así y no de otra forma

- La deuda de la tarjeta se suma en la interfaz con los cobros que el canal ya manda. Agregarla al
  canal obligaba a tocar el proceso principal sin necesidad.
- Después de cada acción, incluido pasar a ex cliente, se vuelven a pedir las membresías. Editarlas a mano en la pantalla
  duplicaría las reglas y podría mostrar algo que no está guardado.
- Pagar y anular cobros sigue en Cobros, para no tener dos lugares que hagan lo mismo.
- Recalcular con la misma fecha conserva el motivo y las marcas que sigan siendo válidas
  (`keptChoices`). Cambiar la fecha las borra, porque es otro cierre.
- Cuando el canal rechaza porque los datos cambiaron, se borran las casillas marcadas: el coach
  decide de nuevo sobre lo que ve ahora. El motivo escrito se conserva.

## 6. Qué podría romperse

- Un campo nuevo del panel puesto fuera de la vista previa podría volver a enviar el formulario con
  Enter.
- Un cambio nuevo en las membresías hecho desde otra parte del detalle tendría que subir el
  contador, o la sección quedaría con datos viejos.
- Un código de error nuevo del cierre se muestra como aviso general. Si significa «la vista previa
  quedó vieja», hay que agregarlo a la lista de `membership-closing-view.ts`.
- Si la recarga falla después de guardar, la tarjeta sigue mostrando lo anterior. El aviso de arriba
  lo dice y el proceso principal rechaza repetir el cierre.
- «Hoy» es el del momento en que se cargó la sección. Si la app queda abierta pasada la medianoche,
  la fecha por defecto es la del día anterior.

## 7. Autoevaluación

1. ¿Por qué la confirmación manda los id de los cobros posteriores?
2. ¿Qué pasaría si la sección de membresías siguiera usando la etapa como `key`?
3. ¿Por qué hay dos números de deuda en la vista previa?

### Respuestas

1. Para que no se cierre con una lista distinta de la que el coach revisó. Si cambió, no se guarda
   nada.
2. Al pasar a ex cliente se destruiría y volvería a crear: aparecería «Cargando…» y se perderían el
   aviso del resultado y el foco.
3. Porque los cobros posteriores que no se anulan también quedan por cobrar. Un solo número
   escondería una parte de la deuda.
