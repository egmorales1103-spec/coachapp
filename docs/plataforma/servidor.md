# Servidor de la plataforma

Estado: **solo desarrollo, con datos ficticios.** Las decisiones están en el [ADR 0003](../adr/0003-plataforma-de-dos-lados.md); qué datos toca, en [privacidad.md](privacidad.md).

## Cómo correrlo

```bash
npm run plataforma                      # cliente, servidor y escritorio ficticio
npm run plataforma -- --solo-servidor   # sin abrir el escritorio
npm run plataforma -- --detalle         # muestra además la salida de cada proceso
npm run build:servidor                  # construye dist-plataforma/server
```

`npm run plataforma` crea una clave al azar y usa una carpeta temporal para la base del servidor y los datos del escritorio: no toca los datos de desarrollo. Al cerrar la app, o con Ctrl+C en cualquier momento, termina sus procesos y borra esa carpeta.

Antes de mostrar los enlaces, carga cuatro semanas de entrenamientos y comidas ficticias de Gabriela y Hugo por la misma API que usa el celular (`scripts/plataforma-historial.mjs`). Karla queda sin entrar, para probar la primera vez.

## Variables

| Variable | Para qué | Si falta |
|---|---|---|
| `COACHDESK_ACCESO_CLIENTES` | Debe ser `1` | No arranca |
| `COACHDESK_ENTORNO` | Debe ser `desarrollo` | No arranca |
| `COACHDESK_CLAVE_INSCRIPCION` | Clave para conectar un escritorio, de 24 caracteres o más | No arranca |
| `COACHDESK_SERVIDOR_HOST` | Dirección donde escucha | `127.0.0.1` |
| `COACHDESK_SERVIDOR_PUERTO` | Puerto | `4310` |
| `COACHDESK_SERVIDOR_BASE` | Archivo de la base | `datos-servidor/plataforma.db` |
| `COACHDESK_SERVIDOR_ORIGEN` | Dirección pública cuando hay HTTPS delante, como `https://ejemplo.com`. Con ella se comprueba `Origin` y la cookie va con `Secure`; la app solo funciona desde esa dirección. Admite `http` solo en esta computadora o con la variable de abajo | La dirección con que se abrió, por `http` |
| `COACHDESK_SERVIDOR_RED_LOCAL_SIN_HTTPS` | Con `1`, la cookie funciona sin HTTPS fuera de esta computadora | Apagada |

Para probar en un celular de la misma red: `COACHDESK_SERVIDOR_HOST=0.0.0.0` y `COACHDESK_SERVIDOR_RED_LOCAL_SIN_HTTPS=1`. Sin HTTPS el celular no puede instalar la app ni usarla sin conexión, y cualquiera en esa red puede leer lo que viaja. Usalo solo con datos ficticios.

## Rutas

Toda respuesta de `/api` es JSON. Las que no devuelven datos responden `200 {}`. Los errores tienen la forma `{ "error": { "code", "message" } }`. POST y PUT exigen `Content-Type: application/json`, también para salir.

### Coach (`Authorization: Bearer <token>`)

| Ruta | Respuesta |
|---|---|
| `POST /api/coach/enroll` | `{ token }`. No lleva token; usa la clave de inscripción |
| `GET /api/coach/status` | `{ apiVersion, acknowledgedThrough, clients }`: cada acceso vigente con su nombre publicado, revisión y primer ingreso |
| `PUT /api/coach/clients/:id/snapshot` | `{ revision }`; 409 `revision-stale` con `currentRevision`; 410 `access-revoked` |
| `PUT /api/coach/clients/:id/invitation` | `{}`; cancela las anteriores; 409 `invitation-conflict`; 410 `access-revoked` |
| `DELETE /api/coach/clients/:id/access?through=N` | `{ clientId, removed: true }`, también al repetirlo. N es el último registro bajado; si ese cliente tiene otros más nuevos, 409 `events-pending` con `pendingThrough`; si N todavía no existe, 400 `through-ahead`. En ambos casos no borra nada. Al borrar recuerda solo el identificador retirado |
| `GET /api/coach/events?after=N` | `{ events, hasMore }`, por secuencia: hasta 100 registros o 2 MB por página |
| `POST /api/coach/events/ack` | `{}`; 409 `acknowledge-ahead`. No borra registros |

### Cliente (cookie de sesión)

| Ruta | Respuesta |
|---|---|
| `POST /api/client/redeem` | `{ spaceId }` y la cookie; 400 `code-invalid` para todo código que no sirva |
| `GET /api/client/me` | `ClientSpace`, con los registros más recientes: hasta 1.000 o 1 MB. La copia descargada los trae todos |
| `POST /api/client/consent` | `{}`; 400 `consent-outdated` si la versión no es la vigente |
| `POST /api/client/events` | `{ accepted }`, con los repetidos incluidos. Puede ser solo una parte del lote: lo que no está en la lista no se guardó |
| `GET /api/client/export` | Archivo JSON con todo lo guardado |
| `POST /api/client/logout` | `{}`; cierra solo este dispositivo |

- **401 `session-required`:** no hay sesión. **403 `consent-required`:** hay sesión y falta aceptar.
- **409 `space-mismatch`:** la app declara en `X-CoachDesk-Space` de qué espacio son sus datos (`spaceId`). Es obligatorio en `consent` y `events`; en `me` y `export` se comprueba si viene. Si falta donde es obligatorio o no es el espacio de la sesión, no se guarda ni se entrega nada. `logout` no lo pide.
- `spaceId` es un hash estable del acceso: no revela el identificador que usa el coach. Lo devuelven `redeem`, `me` y el 403 `consent-required`.
- Descargar la copia y pedir el borrado exigen sesión, pero no aceptación. En un lote mezclado sin aceptación se guarda solo la solicitud de borrado.
- Los POST del cliente exigen que `Origin` sea del mismo sitio, con el mismo esquema y puerto; si no, 403 `origin-rejected`.
- La sesión dura 90 días y se renueva con el uso. Volver a abrir el enlace en el mismo dispositivo no gasta otro de los tres usos.
- Límites por dirección: 10 intentos cada 10 minutos en `enroll` y en `redeem`, 600 solicitudes por minuto en total y 60 conexiones abiertas. Al pasarse de intentos o solicitudes: 429 con `Retry-After`; las conexiones de más se cierran.
- Cada cliente puede guardar hasta 20 MB de registros; después, 507 `storage-full`. La solicitud de borrado se acepta igual. Se guarda una sola por cliente; las repetidas se responden como aceptadas.
- El cuerpo máximo es 1,5 MB; en `enroll`, `redeem`, `consent` y `logout`, 4 KB.
- Si otro proceso tiene ocupada la base, responde 503 `busy` con `Retry-After` en un cuarto de segundo.
- Al retirar un acceso, el cliente queda afuera al instante y sus registros se borran por tandas, sin frenar a los demás. La respuesta llega al terminar; si se corta, el borrado sigue y se retoma al arrancar o al repetir el retiro.
- Al retirar un acceso o reemplazar una publicación, lo anterior se borra también del archivo auxiliar de SQLite (WAL). Si algo lo impide, se reintenta solo, al arrancar y al repetir el retiro.

`GET /salud` responde `{ "estado": "ok" }`. El resto sirve la app construida en `dist-plataforma/client`, que se lee al arrancar: si la reconstruís, reiniciá el servidor.

## Qué falta para publicarlo

1. **D18 y D32 resueltas** con el abogado. Antes, ningún dato real.
2. Dominio y HTTPS, con `Strict-Transport-Security`. Definir `COACHDESK_SERVIDOR_ORIGEN`.
3. Si hay un proxy delante, leer de él la dirección real: hoy todos sus visitantes contarían como uno en los límites de intentos y de conexiones.
4. Disco o base cifrada, y respaldos cifrados con una restauración probada. Restaurar un respaldo viejo repite números de secuencia y revive datos borrados: hace falta un procedimiento para ambos casos.
5. Permitir otro entorno además de `desarrollo`, y quitar la opción sin HTTPS.
6. Forma de retirar el token de un escritorio perdido.
