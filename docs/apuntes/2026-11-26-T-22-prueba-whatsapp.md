# Apuntes — T-22: prueba corta de WhatsApp

Fecha: 2026-11-26 · rama `feat/prueba-whatsapp` · Entrega 1 · ficha en [docs/tareas/T-22-prueba-whatsapp.md](../tareas/T-22-prueba-whatsapp.md)

## Orden de lectura (≈ 35 min)

| Min | Archivo | Para qué |
|---|---|---|
| 5 | `docs/tareas/T-22-prueba-whatsapp.md` | Qué se pidió y las preguntas abiertas |
| 10 | `src/main/whatsapp/link.ts` | Todo el código importante (90 líneas) |
| 10 | `tests/whatsapp-link.test.ts` | Qué se garantiza y qué casos raros se probaron |
| 5 | `scripts/t22-whatsapp.mjs` | Cómo se llama a `shell.openExternal` |
| 5 | `docs/pruebas/T-22-whatsapp.md` | Los casos que solo vos podés correr |

## Rompelo vos

Corré `npm test` después de cada cambio y volvé a dejar el código como estaba.

1. En `link.ts`, cambiá `encodeURIComponent(text)` por `encodeURI(text)`. Falla «codifica tildes, ñ, saltos de línea y & # % ?»: `encodeURI` deja pasar `&`, `#` y `?`, que cortarían el mensaje.
2. En `isWhatsAppLink`, borrá la línea `parsed.hostname === WHATSAPP_HOST &&`. Falla «rechaza lo que no es WhatsApp» con el primer enlace de `example.com`. Fijate que otros enlaces ajenos siguen rechazados por otra condición: cada condición tapa un hueco distinto.
3. Cambiá `LOCAL_DIGITS = 8` por `7`. Falla «toma 8 dígitos como +506»: el 8 deja de recibir el prefijo 506 y `'1234567'` pasaría a ser un teléfono válido.

## 1. Qué se construyó

- Una función que arma el enlace `https://wa.me/<número>?text=<texto>` y otra que confirma que un enlace es de WhatsApp antes de abrirlo.
- Un script descartable para probar a mano qué hace Windows al abrir ese enlace, con y sin internet.
- La tabla de casos manuales. Los resultados están «pendientes (Gabriel)»: no se inventaron.

## 2. El flujo, paso a paso

Hoy solo existe en el script. Lo que hará T-32 en la app es parecido:

1. Se normaliza el teléfono: se quitan espacios, guiones y paréntesis; 8 dígitos reciben el 506.
2. Se codifica el texto y se arma `https://wa.me/50688887777?text=...`.
3. `isWhatsAppLink` revisa el resultado final. Si no pasa, no se abre nada.
4. `shell.openExternal(url)` pide a Windows que abra el enlace.
5. Windows decide si lo abre WhatsApp Desktop o el navegador. La app solo ve si la promesa resolvió o lanzó error.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/main/whatsapp/link.ts` | Funciones puras: teléfono, enlace, validación y texto del recordatorio |
| `tests/whatsapp-link.test.ts` | Pruebas automáticas de esas funciones |
| `scripts/t22-whatsapp.mjs` | Script manual con Electron; `--dry` no abre nada |
| `docs/pruebas/T-22-whatsapp.md` | Tabla de casos manuales y conclusión provisional |
| `docs/tareas/T-22-prueba-whatsapp.md` | Ficha, con las preguntas abiertas |

No se tocó ningún archivo de `ipc.ts`, `preload`, `main/index.ts` ni `db/`.

## 4. Conceptos nuevos

- **Función pura:** devuelve siempre lo mismo para los mismos datos y no toca disco, red ni pantalla. Por eso se prueba sin Electron.
- **Codificación de URL (percent-encoding):** en una dirección, `&`, `#`, `?` y los espacios significan algo. Para usarlos como texto se escriben como `%26`, `%23`, `%3F`, `%20`. Un salto de línea es `%0A`.
- **`shell.openExternal`:** pide al sistema operativo que abra una dirección con el programa que tenga asignado. Le entrega el enlace a otro programa y no sabe qué pasó después.
- **Unión discriminada:** el tipo `{ ok: true, url } | { ok: false, reason }`. TypeScript obliga a revisar `ok` antes de usar `url`.
- **Lista permitida (allowlist):** en vez de bloquear enlaces malos, solo se acepta lo conocido (`https`, `wa.me`, un número). Lo desconocido queda afuera.
- **E.164:** estándar de teléfonos internacionales: hasta 15 dígitos con código de país.

## 5. Decisiones no obvias

| Elegí | Descarté | Por qué |
|---|---|---|
| Comparar el servidor exacto con `new URL()` | Buscar «wa.me» en el texto o con `startsWith` | `https://wa.me.malo.com` y `https://malo.com/wa.me` también empiezan o contienen «wa.me» |
| Rechazar un teléfono raro | Quitar en silencio lo que no es dígito | Adivinar puede escribirle a otra persona; un rechazo se corrige |
| `isWhatsAppLink` revisa el enlace final, aunque lo armó nuestra función | Confiar en `buildWhatsAppLink` | Una barrera propia no depende de que quien llama la use bien |
| `link.ts` sin importaciones, para que el script lo cargue sin compilar | Montar un build para el script | Electron 45 ejecuta `.ts` directo (se comprobó); es una prueba descartable |
| Código en `src/main/whatsapp/` | Dejarlo solo en `scripts/` | T-32 lo reutiliza y así queda cubierto por tipos, lint y pruebas |
| Monto y fecha ya formateados como texto | Formatear dinero aquí | El dinero en céntimos es de T-16; no se duplica esa regla |

## 6. Qué podría romperse

- **Las hipótesis de la conclusión.** Nada se comprobó contra Windows: puede que `openExternal` se comporte distinto a lo supuesto. Por eso es hipótesis hasta que corras los casos.
- **Reglas sin definir** (ficha, «Preguntas abiertas»): longitud del teléfono, prefijo `00`, redacción del mensaje y otros enlaces de WhatsApp.
- **Cargar `.ts` desde `.mjs`** depende de que Electron siga ejecutando TypeScript directo. Si una versión nueva no lo hace, el script falla, no la app.
- **Textos muy largos** podrían superar el límite de dirección de algunos navegadores. No se probó.

## 7. Preguntas de autoevaluación

1. ¿Por qué `encodeURI` rompe un mensaje con `&` y `encodeURIComponent` no?
2. ¿Por qué `https://wa.me@malo.com/50688887777` es peligroso y cómo lo detecta el código?
3. Si `openExternal` resuelve sin error, ¿podemos afirmar que se abrió WhatsApp? ¿Por qué?

### Respuestas

1. `encodeURI` está pensada para una dirección completa y deja `&`, `#` y `?` como están; allí significan «otro parámetro», «fragmento» y «inicio de parámetros». `encodeURIComponent` los convierte en `%26`, `%23` y `%3F`, así que quedan como texto.
2. Lo que está antes de la `@` es usuario; el servidor real es `malo.com`. `new URL()` lo separa, y el código exige `hostname === 'wa.me'` y usuario vacío, de modo que se rechaza.
3. No. Resolver solo indica que Windows aceptó el pedido. El enlace pudo abrirse en el navegador, o WhatsApp pudo abrirse sin internet. Por eso el aviso de T-32 debe ser prudente.
