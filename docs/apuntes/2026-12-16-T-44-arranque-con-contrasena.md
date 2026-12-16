# Apunte — T-44: arranque con contraseña

PR #98 y #99 (el motor, T-44a) y #103 (canales y arranque bloqueado, T-44b). El archivo de clave está en el apunte de T-43.

## 1. Qué se construyó

La app ahora abre bloqueada: hasta que se escribe la contraseña no lee datos, no hace respaldos ni genera cobros.
Los datos que estaban sin proteger se cifran sin perder nada, aunque el proceso se corte a la mitad.
Si se olvida la contraseña, el código de recuperación permite crear una nueva. Las pantallas llegan con T-45.

## 2. El flujo

**Al abrir la app**

1. Se crea la ventana y solo se registran los canales `security:*`. Los demás todavía no existen.
2. `readStartupState` mira la carpeta de datos y decide: crear contraseña, proteger datos existentes, desbloquear o «falta el archivo de clave».
3. La persona crea la contraseña o la escribe.
4. Con la clave, se abre la base, se hace el respaldo, se generan los cobros que faltaban, se registran los demás canales y arranca el vigilante del día.

**Cifrar datos existentes** (una sola vez)

1. Se escribe primero el archivo de clave.
2. Se guarda una copia sin cifrar, comprobada.
3. Se crea `datos.db.cifrando` cifrado y se compara con el original: integridad, versión y filas por tabla.
4. Se renombra `datos.db.cifrando` sobre `datos.db`, en un solo paso.
5. En la siguiente apertura que funciona, se borra la copia sin cifrar.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/main/security/session.ts` | Crear, desbloquear y recuperar, una operación a la vez |
| `src/main/security/startup-state.ts` | Decide en qué estado está la carpeta de datos |
| `src/main/security/encrypt-existing.ts` | Cifra los datos existentes y borra las copias sin cifrar |
| `src/main/security/attempts.ts` | Espera creciente tras cinco fallos seguidos |
| `src/main/security/handlers.ts` | Los canales `security:*` y el archivo de clave elegido a mano |
| `src/main/db/encrypted-export.ts`, `file-header.ts` | Copiar una base a un archivo cifrado; saber si un archivo está sin cifrar |
| `src/main/index.ts` | El orden nuevo del arranque |
| `src/shared/security.ts`, `ipc.ts`, `src/preload/index.ts` | Tipos, códigos de error y puente con la interfaz |

## 4. Conceptos nuevos

- **Máquina de estados:** la app siempre está en un estado conocido (por ejemplo, «desbloquear») y cada operación solo se permite en algunos.
- **Operación reanudable:** cada paso deja el disco en una situación que la siguiente apertura reconoce y puede continuar.
- **Cola de operaciones:** cada pedido espera a que termine el anterior. Evita que dos desbloqueos a la vez abran la base dos veces.
- **Espera creciente:** desde el quinto fallo seguido, 30 segundos, y se duplica hasta 5 minutos.

## 5. Por qué se hizo así

- **Canales que no existen antes de desbloquear**, en vez de canales que revisan un permiso: no se puede olvidar la revisión en uno.
- **Copiar a un archivo nuevo y renombrar**, en vez de cifrar el archivo original: si algo se corta, `datos.db` sigue entero.
- **El archivo de clave se escribe antes de cifrar:** nunca hay datos cifrados sin la forma de abrirlos.
- **El cifrado se encendió al final** (T-44b), cuando respaldo y restauración ya sabían usar la clave.
- **El archivo de clave elegido a mano** se copia solo si de verdad abre los datos; un archivo equivocado no deja la app sin salida.

## 6. Qué podría romperse

- Sin contraseña ni código, los datos se pierden.
- Si el proceso muere mientras se escribe la copia sin cifrar, puede quedar un `.parcial-journal` de 0 bytes, sin datos.
- No se probaron los cuadros reales de Windows, disco lleno real al cifrar ni un corte de energía.
- La espera de intentos está en memoria: cerrar y abrir la app la reinicia. El costo de scrypt sigue frenando.

## 7. Autoevaluación

1. ¿Por qué se escribe el archivo de clave antes de cifrar los datos?
2. Si el proceso muere con `datos.db.cifrando` a medias, ¿qué pasa en la siguiente apertura?
3. ¿Qué pasa si alguien llama `contacts:list` antes de desbloquear?

**Respuestas**

1. Para que no existan nunca datos cifrados con una clave que no quedó guardada.
2. `datos.db` sigue sin cifrar y el archivo de clave existe, así que el estado es «desbloquear con cifrado pendiente»: se descarta el archivo a medias y se cifra de nuevo.
3. La llamada se rechaza porque ese canal todavía no está registrado.
