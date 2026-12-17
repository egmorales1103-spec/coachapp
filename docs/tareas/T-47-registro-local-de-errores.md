# Ficha de tarea — T-47: registro local de errores sin datos personales

Estado: **aprobada por Gabriel el 2026-12-17, con las 7 decisiones recomendadas** · integrada el mismo día en los PR #108, #110 y #111 · CRM: CD-T-47 en `docs/plan_crm.json` (actualizado) · Cierre · Tamaño M · Verificador: **sí** · Depende de: T-08 (integrada)

Primera de tres fichas que se implementan en orden: **T-47** → [T-49](T-49-instalador-candidato.md) → [T-50](T-50-actualizacion-y-vuelta-atras.md).

Va en **dos PR**: la parte 1 crea el registro y lo conecta al arranque, al respaldo y a los fallos no atrapados; la parte 2 lo conecta a los canales del negocio y **absorbe T-60**, que pide lo mismo (decisión 1). No crea migraciones, no agrega dependencias y no depende de D17, D18 ni D32.

## Objetivo

Cuando algo falla en la computadora de un coach, hoy no queda ningún rastro: el coach ve «No se pudo registrar el pago» y la causa (por ejemplo, disco lleno) se pierde en un `catch` vacío. Con esta tarea la causa técnica queda en un archivo local que se puede leer al dar soporte, **sin ningún dato personal**, aunque el archivo se envíe por correo.

## Punto de entrada

- `src/main/index.ts`: arranque, `stopWithStartupError`, registro de canales y ventana.
- Carpeta nueva `src/main/error-log/`: `entry.ts` (función pura que convierte un error en una entrada segura) y `error-log.ts` (escribir, rotar y frenar repetidos).
- Parte 1, lugares que hoy descartan la causa: `src/main/backup/{daily,handlers,settings}.ts`, `src/main/charge-generation/day-watcher.ts`, `src/main/db/open.ts`, `src/main/restore/{handlers,inspect,restore}.ts` y `src/main/security/{handlers,session,encrypt-existing,key-file}.ts`.
- Parte 2: los `catch` de `contacts`, `follow-ups`, `plans`, `memberships`, `charges`, `charge-generation/summary.ts`, `dashboard` y `whatsapp/reminder.ts`.
- Pruebas: `tests/error-log-entry.test.ts` y `tests/error-log.test.ts`, nuevos.

## Qué se guarda

Archivo `errores.log` en la carpeta de datos (`%APPDATA%\coachapp`, o `coachapp-dev` en desarrollo). Una línea JSON por error:

```json
{"at":"2026-12-17T21:04:05.120Z","version":"0.1.0","area":"charges:pay","problem":"payment-failed","name":"SqliteError","code":"SQLITE_FULL","place":"index.js:1423:18","repeated":0}
```

| Campo | De dónde sale | Por qué es seguro |
|---|---|---|
| `at` | Hora UTC | No identifica a nadie |
| `version` | `app.getVersion()` | Constante del instalador |
| `area` | Nombre del canal (`src/shared/ipc.ts`) o de una lista fija: `startup`, `backup`, `restore`, `security`, `day-watcher`, `window`, `uncaught` | Lista cerrada en el tipo |
| `problem` | El código que recibe la interfaz, o uno fijo | Constante del código |
| `name` | Clase del error, solo si está en una lista cerrada; si no, `Error` | Una librería no puede meter texto propio |
| `code` | `error.code`, o el de su `cause` (hasta 3 niveles), solo si tiene forma de código (`SQLITE_…`, `E…`, `ERR_…`) o es el `kind` de un error propio | El resto se descarta |
| `place` | Archivo, línea y columna del primer marco propio de la pila, **sin carpeta** | La ruta completa incluye el nombre de usuario de Windows |
| `repeated` | Cuántas veces iguales se omitieron desde la última línea | Número |

**Nunca se guarda:** el mensaje del error, la pila completa, rutas, lo que escribió el coach, ids, nombres, teléfonos, montos, contraseñas, códigos ni claves. El mensaje se excluye siempre, también el de los errores propios (decisión 2).

## Alcance

### Parte 1 — Registro y proceso

Entra:
- `toLogEntry(...)`, pura, con la tabla de arriba.
- `configureErrorLog({ folder, version, now? })`, que se llama una vez al arrancar, y `logError(area, problem, error?)`. Sin configurar (en las pruebas de otros módulos) no hace nada.
- Escritura síncrona con `appendFileSync`: la entrada tiene que quedar aunque la app se cierre enseguida.
- **Rotación:** al pasar de 512 KB, `errores.log` pasa a `errores.1.log` y reemplaza al anterior. Nunca hay más de dos archivos, cerca de 1 MB en total.
- **Repetidos:** la misma combinación de `area`, `problem`, `code` y `place` se escribe como máximo una vez por hora; la siguiente línea dice cuántas se omitieron. El vigilante del día reintenta cada minuto y sin esto llenaría el archivo.
- `logError` **nunca lanza**. Si no puede escribir, avisa una sola vez por consola con un texto fijo.
- Fallos no atrapados del proceso principal: se registran, se muestra un aviso fijo en español y la app se cierra (decisión 3). Una promesa rechazada sin atrapar solo se registra.
- Arranque que falla (`stopWithStartupError`), incluido el de una migración.
- Respaldo: copia diaria fallida y poda fallida, **sin la ruta de la carpeta** (nota del cierre de T-38). Carpeta sin elegir o USB desconectada no se registran: no son errores y la pantalla ya los avisa.
- Generación de cobros con resultado `failed`, usando el `errorCode` que el reporte ya trae.
- Vigilante del día: si avisar a la interfaz (`onReport`) lanza, se registra y el vigilante sigue funcionando (hallazgo D2 del verificador de T-25).
- Restauración y seguridad: fallos técnicos. Una contraseña o un código incorrectos **no** se registran.
- Los `console.warn` actuales de `open.ts`, `restore.ts`, `inspect.ts` y `session.ts` pasan a `logError`.
- Ventana: `render-process-gone` y `child-process-gone` (motivo y código de salida) y errores no atrapados de la interfaz (decisión 4).

### Parte 2 — Canales del negocio (T-60)

Entra:
- Cada `catch` de los módulos de la parte 2 que devuelve un código de falla inesperada pasa a `catch (error)` y llama a `logError` con su canal y ese mismo código.
- Una función única para registrar canales en `src/main/index.ts`: si un manejador lanza o rechaza, se registra con el nombre del canal y el error sigue su camino como hoy.

### No entra (ninguna de las dos partes)

- Cambiar mensajes, códigos o comportamiento de los canales. La interfaz recibe exactamente lo mismo que hoy.
- Errores de validación y respuestas normales («sin nombre no se guarda»): no son fallas.
- `catch` que son parte del flujo esperado: carpeta que no existe, archivo que no es base, texto que no es URL. El PR lista cuáles se dejaron y por qué.
- Enviar el registro a algún lado. No hay red ni telemetría.
- Pantalla o botón para ver el registro (decisión 5). T-53 explica al coach dónde está.
- Recuperar la ventana si la interfaz se cae.
- Otros pendientes: T-58, T-59, T-62, T-63 y T-64.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** En los archivos que se tocan, los antiguos se quitan.
- Ninguna dependencia nueva.
- Ningún `catch` de una falla inesperada queda sin registrar, salvo los listados en el PR con su motivo.

Caso normal
- Un pago que falla por disco lleno deja una línea con `charges:pay`, `payment-failed` y `SQLITE_FULL`, y el coach ve el mismo mensaje que hoy.
- Dos fallas distintas dejan dos líneas; cada línea es JSON válido.
- Usar la app sin fallas no crea el archivo.
- Una contraseña incorrecta no deja línea.
- Al pasar de 512 KB se rota y quedan dos archivos como máximo.
- La misma falla 60 veces en una hora deja una línea; la primera después de esa hora dice `repeated: 59`.

Dato inválido o faltante
- Error con nombre, teléfono, monto, ruta `C:\Users\…`, contraseña o código de recuperación en el mensaje, en `name`, `code`, `path`, `cause` o la pila: nada de eso aparece en el archivo.
- Lanzar algo que no es un `Error` (texto, `null`, `undefined`, objeto con propiedades que lanzan al leerlas): se registra como `Error` sin lanzar.
- `cause` circular: termina y registra.
- Mensaje con saltos de línea que imita un marco de pila: no altera `place` ni parte la línea en dos.

Servicio externo caído
- Disco lleno, carpeta de solo lectura o `errores.log` bloqueado por otro programa: la operación original responde igual que hoy y la app sigue.
- `errores.log` existe y es una carpeta, o no se puede rotar: igual que el anterior.
- La base no abre al arrancar: queda la línea `startup` y el aviso de siempre.
- La interfaz se destruye mientras el vigilante avisa: línea `day-watcher`, sin cuadro de error, y la siguiente revisión corre.

## Verificación

- `npm run verificar` en cada PR, con la salida real.
- **Prueba de fuga:** una tabla de errores con datos inventados reconocibles en cada propiedad posible; se lee el archivo como texto y se comprueba que ninguno aparece.
- Verificador independiente con solo la ficha: intenta que un dato personal llegue al archivo, que el registro rompa una operación de dinero y que un fallo inesperado no deje rastro.
- Prueba con Playwright en una carpeta temporal: bloquear la base, registrar un pago y leer la línea; provocar un fallo no atrapado y ver el aviso.
- **Comprobar en la app empaquetada**, no solo en desarrollo, que `place` sale sin carpeta y que los errores de la interfaz se registran.

## Entrega

- Parte 1: rama `feat/registro-de-errores`. Parte 2: rama `feat/registro-de-errores-canales`, después de integrar la 1. Cada PR con menos de 400 líneas sin contar pruebas.
- Resumen del cambio, archivos, comandos con su salida real y una línea de ejemplo real del registro.
- Antes del merge, Gabriel explica el cambio.
- Al cerrar: apunte; T-47 **y T-60** marcadas en `docs/plan.md` y `docs/plan_crm.json`; `src/main/error-log/` en el mapa del CLAUDE.md.

## Decisiones de diseño (aprobadas el 17 dic 2026, las recomendadas)

1. **T-60 se absorbe en la parte 2.** Recomendado: **sí**. T-60 pide «guardar la causa técnica de las fallas de los canales», que es lo mismo conectado a más lugares. Sin ella, T-47 solo registraría caídas y respaldos, y casi todas las fallas que ve un coach seguirían sin rastro. Alternativa: dejar T-60 como tarea aparte; T-49 igual la espera.
2. **No guardar nunca el mensaje del error.** Recomendado: **sí**. Los mensajes de Windows y Node incluyen rutas con el nombre del usuario, y no se puede garantizar qué pone una librería. Se pierde detalle, pero código, canal y línea alcanzan para ubicar la falla. Alternativa: guardarlo y borrar lo que parezca personal; un filtro así siempre deja pasar algo.
3. **Cerrar la app ante un fallo no atrapado del proceso principal.** Recomendado: **registrar, avisar y cerrar**. Después de un fallo así no se sabe en qué estado quedó la app, y maneja dinero; una transacción a medias se deshace sola. Hoy Electron muestra un cuadro técnico en inglés y sigue. Alternativa: registrar y seguir.
4. **Errores de la interfaz.** Recomendado: **escucharlos desde el proceso principal** (evento `console-message` de la ventana) y guardar solo archivo y línea, nunca el texto. Así no hace falta un canal nuevo que reciba texto libre. El implementador comprueba primero que el evento llega con los fallos no atrapados; si no, para y consulta. Alternativa: dejar la interfaz fuera.
5. **Sin pantalla ni botón.** Recomendado: **sí, sin nada en la interfaz**. El coach no puede interpretarlo, y T-53 le dice qué archivo enviar. Alternativa: un botón «Abrir la carpeta del registro», que pide una excepción a la regla «abrí solo enlaces de WhatsApp».
6. **Función compartida, no un parámetro en cada canal.** Recomendado: **sí**, con `configureErrorLog` al arrancar. Pasarlo por parámetro cambiaría la firma de más de 30 funciones y sus pruebas.
7. **Sin cifrar.** Recomendado: **sí**. Tiene que poder leerse justo cuando la base no abre. Por eso la regla de no guardar datos personales no admite excepciones.

## Riesgos

- **Que se filtre un dato personal.** Es el riesgo principal. Se admite solo lo de listas cerradas, en vez de filtrar lo malo, y la prueba de fuga cubre cada propiedad.
- **Que el registro rompa lo que observa.** `logError` nunca lanza y se prueba con el disco fallando durante un pago.
- **Que la línea no diga nada:** el código va empaquetado y `place` apunta al paquete, no al archivo original. Se lee con el `out/` de esa versión; por eso T-49 guarda el commit exacto de cada instalador.
- **Que el PR 2 parezca mecánico y esconda un cambio de comportamiento.** El verificador compara respuestas antes y después.
