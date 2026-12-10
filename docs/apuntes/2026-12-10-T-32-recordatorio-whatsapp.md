# Apunte — T-32: recordatorio de cobro por WhatsApp

## 1. Qué se construyó

La app ya puede abrir WhatsApp con un mensaje escrito para recordar un cobro pendiente o vencido.
No envía nada ni guarda nada: el coach decide si aprieta «enviar».
La lista de cobros también dice qué filas no se pueden recordar y por qué. El botón llega en T-33.

## 2. El flujo

1. La interfaz llama a `window.api.openReminder({ chargeId })`.
2. El proceso principal valida el id, lee el cobro y el contacto, y calcula el estado con la fecha de hoy.
3. Si está pagado, anulado o el teléfono falta o no sirve, responde con un código de error.
4. Arma el texto fijo, el enlace `https://wa.me/...` y revisa el enlace final.
5. Pide al sistema que lo abra y espera como máximo 10 segundos.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/main/whatsapp/reminder.ts` | El canal: valida, arma y abre |
| `src/main/whatsapp/eligibility.ts` | Decide si un cobro se puede recordar; lo usan la lista y el canal |
| `src/main/whatsapp/format.ts` | Monto y fecha como se leen en el mensaje |
| `src/main/whatsapp/link.ts` | Enlace y texto; ahora usa la regla del teléfono de la app |
| `src/main/charges/list.ts`, `src/shared/charge-list.ts` | Campo `reminder_blocked_by` en cada fila |
| `src/shared/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts` | Canal `reminders:open` |
| `tests/reminders.test.ts` y pruebas de enlace y lista | Casos normales, inválidos y de fallo |

## 4. Conceptos nuevos

**Tiempo máximo con `Promise.race`.** Una promesa puede no terminar nunca. `Promise.race` recibe dos y
devuelve la que termine primero: la llamada real y un temporizador de 10 segundos. Importante: la
carrera no cancela la que pierde. Si el sistema abre WhatsApp en el segundo 11, igual se abre. Por eso
no se reintenta y el mensaje pide revisar antes. El temporizador se apaga con `clearTimeout`.

**Pasar la dependencia como parámetro.** El canal no importa `shell` de Electron: recibe
`openExternal`. En la app es el real; en las pruebas es uno falso que anota lo que recibió.

**Que un dato no salga.** La consulta de la lista lee el teléfono, calcula el motivo y lo quita de la
fila antes de responder: `const { contact_phone, ...charge } = row`.

## 5. Por qué así

- Una sola función de elegibilidad: si hubiera dos, la lista y el canal podrían opinar distinto.
- `ChargeListRow` extiende `ListedCharge` en lugar de cambiarlo: el campo solo existe en lo que
  devuelve la lista, y el código que no lo necesita no cambia.
- El error de `openExternal` se convierte en un código propio y su texto se descarta, porque puede
  traer el enlace con el nombre y el teléfono.

## 6. Qué podría romperse

- Si cambia el formato de dinero de la pantalla, hay que cambiar `format.ts`; una prueba lo detecta.
- Éxito no significa enviado: sin internet o sin WhatsApp, `openExternal` responde igual.
- La regla del teléfono ahora rechaza números de más de 8 dígitos sin `+` ni `00`.

## 7. Autoevaluación

1. ¿Por qué no se reintenta si se pasa el tiempo?
2. ¿Por qué se revisa el enlace con `isWhatsAppLink` si la app misma lo armó?
3. ¿Por qué la lista no entrega el teléfono para que la pantalla decida?

**Respuestas.** 1: la primera llamada sigue viva y un reintento podría abrir dos chats. 2: es la última
barrera antes de abrir algo fuera de la app; protege de un error al armarlo. 3: la interfaz no lo
necesita y así la regla vive en un solo lugar.
