# T-22 — Prueba manual de WhatsApp

Cómo correr un caso (desde la raíz del repo, después de `npm ci`):

```powershell
npx electron scripts/t22-whatsapp.mjs <caso>
```

`<caso>` es `1`, `2`, `3`, `4a`, `4b`, `5` o `6`. Agregá `--dry` para armar y validar el enlace sin abrir nada. Los datos son ficticios (número 8888 7777, «Ana Ficticia»). Anotá el resultado del script y lo que viste en pantalla.

## Casos

| # | Caso | Cómo prepararlo | Resultado esperado de la app (hipótesis) | `openExternal` | Qué vio el usuario | Resultado |
|---|---|---|---|---|---|---|
| 1 | Con internet y con WhatsApp Desktop | Caso `1` | Abre WhatsApp con el chat y el texto escrito | — | — | pendiente (Gabriel) |
| 2 | Con internet y sin WhatsApp Desktop | Caso `2`, con WhatsApp Desktop desinstalado | Abre el navegador en wa.me, que ofrece instalar o usar la web | — | — | pendiente (Gabriel) |
| 3 | Sin internet | Caso `3`, con Wi-Fi apagado | Abre el navegador con página de error de conexión, o WhatsApp Desktop sin poder enviar | — | — | pendiente (Gabriel) |
| 4a | Teléfono de 8 dígitos (D22: +506) | Caso `4a` | Enlace con `50688887777` | — | — | pendiente (Gabriel) |
| 4b | Teléfono inválido (`123`) | Caso `4b` | La función rechaza; `openExternal` no se llama | — | — | pendiente (Gabriel) |
| 5 | Texto con tildes, ñ, saltos de línea y `& # % ?` | Caso `5` | El texto llega completo y sin cortes | — | — | pendiente (Gabriel) |
| 6 | Enlace que no es de WhatsApp | Caso `6` | Se rechaza; `openExternal` no se llama | — | — | pendiente (Gabriel) |

Ya verificado por pruebas automáticas, sin tu ayuda: que 4b y 6 se rechazan antes de `openExternal`, que el enlace del 4a y del 5 se arma bien y que el texto del 5 se recupera idéntico al decodificar. Lo único que solo se ve a mano es **qué hace el sistema operativo** con el enlace.

En «`openExternal`» escribí `resolvió` o `lanzó error: <mensaje>`, y cuánto tardó.

## Conclusión provisional (HIPÓTESIS: no está comprobada hasta que se ejecuten los casos)

Lo que T-32 **podría detectar y avisar**:
- Teléfono ausente o inválido: antes de abrir nada (comprobado por pruebas automáticas).
- Enlace que no es de WhatsApp: se rechaza (comprobado).
- Que `openExternal` lance error: avisar «no se pudo abrir WhatsApp». Hipótesis: solo ocurre si el sistema no tiene ningún programa para abrir enlaces.

Lo que **probablemente no se puede detectar**:
- Si hay internet: `openExternal` abre el navegador igual y resuelve. Hipótesis: `net.isOnline()` de Electron solo indica que hay una red conectada, no que llegue a internet.
- Si WhatsApp Desktop está instalado: Windows entrega el enlace al navegador o a la aplicación y `openExternal` no informa a cuál.
- Si el coach envió el mensaje: coincide con la ficha («La app no sabe si se envió»).

Consecuencia propuesta, a confirmar con los resultados: el aviso de T-32 debe ser **honesto sobre lo que no sabe** («Se intentó abrir WhatsApp. Si no se abrió, revisá tu conexión o que WhatsApp esté instalado») y no afirmar que no hay internet.
