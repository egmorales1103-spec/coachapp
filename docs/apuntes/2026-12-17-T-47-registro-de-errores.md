# T-47 — Registro local de errores (absorbe T-60)

PR: #108 (registro y proceso), #110 (respaldo, restauración, seguridad y cobros) y #111 (canales del negocio). El #109 se integró por accidente en la rama del #108 y el #110 lo reemplazó.

## 1. Qué se construyó

Cuando algo falla en la computadora de un coach, queda una línea en `errores.log` que dice dónde y por qué.
La línea no lleva ningún dato personal, así que se puede enviar por correo para dar soporte.
Si no se puede escribir el registro, la app sigue igual.

## 2. El flujo

Ejemplo: el coach registra un pago y el disco está lleno.

1. La base lanza un error dentro de `payChargeHandler`.
2. La transacción se deshace: el cobro sigue sin pagar.
3. El `catch` arma la respuesta de siempre (`payment-failed`) y la pasa por `logFailure`.
4. `toLogEntry` arma la línea con el canal, el código y el archivo y número de línea.
5. Si la misma falla ya se escribió en la última hora, solo se cuenta.
6. Si el archivo pasaría de 512 KB, antes se renombra a `errores.1.log`.
7. Se agrega la línea y el coach ve el mismo mensaje que antes de este cambio.

## 3. Archivos

- `src/main/error-log/entry.ts`: convierte un error en una entrada segura.
- `src/main/error-log/error-log.ts`: escribe, rota y frena repetidos; `logFailure` toma el código de la respuesta.
- `src/main/error-log/process-errors.ts`: escucha lo que nadie atrapó.
- `src/main/index.ts`: configura el registro, escucha la ventana y registra todos los canales con una sola función, `handle`.
- Manejadores de respaldo, restauración, seguridad, cobros, contactos, seguimientos, planes, membresías, resumen y recordatorio: registran donde antes se perdía la causa.

## 4. Conceptos nuevos

- **Lista de permitidos:** en vez de borrar lo que parece personal, se guarda solo lo que está en una lista. Lo desconocido no pasa.
- **Pila de llamadas (`stack`):** texto que dice por qué líneas pasó el programa. Trae también el mensaje y rutas, por eso solo se saca archivo, línea y columna.
- **Excepción no atrapada:** un error que ningún `catch` recibió. Node avisa con el evento `uncaughtException`.
- **Rotación de registros:** se guarda el archivo actual y uno anterior para que no crezca sin límite.
- **Envoltorio:** una función que recibe otra y le agrega algo sin cambiarla. `handle` registra lo que un manejador lanza y vuelve a lanzar el mismo error.

## 5. Por qué así

- El mensaje del error no se guarda: puede traer la ruta con el nombre del usuario o algo que escribió el coach.
- Escritura síncrona: la línea queda aunque la app se cierre enseguida.
- Una función global configurada al arrancar evita cambiar la firma de decenas de funciones.
- La app se cierra ante un fallo no atrapado porque no se sabe en qué estado quedó.
- Los errores de la interfaz se escuchan desde el proceso principal: no hace falta un canal que reciba texto libre.
- Una validación («sin nombre no se guarda») no es una falla y no se registra.

## 6. Qué podría romperse

- Si una versión de Electron cambia el texto `Uncaught` de la consola, los errores de la interfaz dejan de registrarse.
- `place` apunta al código empaquetado: hay que leerlo con el `out/` de esa misma versión.
- Un `catch` nuevo que no llame a `logError` o `logFailure` no deja rastro.
- Datos guardados dañados (un precio o una fecha imposibles) devuelven error sin línea, porque no vienen de un `catch`.
- Falta probarlo en el instalador real (T-49) y con un disco realmente lleno al escribir el registro.

## 7. Autoevaluación

1. ¿Por qué no se guarda el mensaje del error?
2. ¿Por qué `logError` no puede lanzar nunca?
3. ¿Qué pasa si la misma falla se repite cada minuto durante una hora?

Respuestas:

1. Puede incluir rutas con el nombre del usuario o datos que escribió el coach.
2. Se llama cuando algo ya falló, a veces por disco lleno. Si lanzara, cambiaría la respuesta de la operación o cerraría la app.
3. Se escribe la primera y las demás solo se cuentan. La primera línea después de la hora dice cuántas se omitieron en `repeated`. Si no vuelve a fallar, esa cuenta no llega al archivo.
