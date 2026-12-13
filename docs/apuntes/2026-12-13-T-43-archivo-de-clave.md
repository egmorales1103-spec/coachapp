# Apunte — T-43: el archivo de clave

## 1. Qué se construyó

El archivo `datos.db.clave`, que guarda la clave de la base de datos protegida de dos maneras: con la contraseña del coach y con un código de recuperación que anota en papel.
También las reglas de la contraseña y el generador del código.
Todavía nadie lo usa: la app no pide contraseña ni cifra nada hasta T-44b. Es una pieza interna con sus pruebas.

## 2. El flujo

Lo que pasará cuando T-44 lo use; hoy solo lo recorren las pruebas.

1. **Crear:** `createKeyMaterial` genera 32 bytes al azar (la clave de la base) y un `keyId` al azar. Con la contraseña y con el código deriva dos llaves (scrypt) y cifra la misma clave dos veces (AES-256-GCM): son los dos «sobres».
2. **Guardar:** `writeKeyFile` escribe un archivo temporal `.parcial`, lo fuerza al disco y lo renombra a `datos.db.clave`. Así el archivo es el viejo o el nuevo, nunca uno a medias.
3. **Abrir:** `unlockWithPassword` o `unlockWithRecoveryCode` leen el archivo, derivan la llave con la sal del sobre correspondiente y lo descifran. Dan la misma clave de 32 bytes.
4. **Recuperar:** tras usar el código, `rewrapKey` cifra la misma clave con una contraseña y un código nuevos y reescribe el archivo entero. La clave de la base no cambia, pero los secretos viejos ya no abren nada.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/main/security/key-file.ts` | El formato del archivo, los dos sobres, abrir, crear, cambiar secretos, leer y escribir de forma atómica, y los errores |
| `src/main/security/recovery-code.ts` | Genera el código de 20 caracteres con `randomInt` |
| `src/shared/rules/password.ts` | Reglas de la contraseña nueva, normalización de la contraseña y del código, y el formato en grupos de 4 |
| `tests/key-file.test.ts` | Pruebas del archivo de clave, con parámetros de scrypt chicos |
| `tests/password-rules.test.ts` | Pruebas de las reglas |

## 4. Conceptos nuevos

- **Derivar una llave (scrypt):** convierte una contraseña en una llave de 32 bytes con un cálculo lento y que gasta mucha memoria a propósito. Probar una contraseña cuesta unos 0,3 s, así que adivinar millones es carísimo.
- **Sal (`salt`):** un valor al azar que se mezcla con la contraseña. Dos personas con la misma contraseña terminan con llaves distintas.
- **Cifrado autenticado (AES-GCM):** además de ocultar el contenido, genera una etiqueta (`tag`). Si alguien cambia un solo byte, descifrar falla en vez de dar basura.
- **Dato asociado:** un texto que no se cifra pero queda atado a la etiqueta. Aquí lleva el tipo de sobre y el `keyId`: un sobre no se puede cambiar de lugar ni copiar a otro archivo.
- **Escritura atómica:** escribir a un temporal y renombrar. El renombre es un solo paso, no queda un archivo cortado.
- **Normalización NFC:** una «é» puede guardarse como un carácter o como «e» más una tilde. NFC las unifica; si no, la misma contraseña escrita desde otro teclado podría no abrir.

## 5. Por qué se hizo así

- **Una clave, dos sobres, y no dos claves:** con una sola clave de base, perder la contraseña no obliga a recifrar todos los datos; basta con otro sobre.
- **Los parámetros de scrypt viajan en el archivo:** se pueden endurecer más adelante sin romper archivos viejos. Los de las pruebas (chicos, para que corran rápido) entran solo por argumento; en producción el valor por defecto está congelado.
- **Se valida todo lo barato antes de gastar un scrypt:** un código mal formado, un archivo dañado o parámetros absurdos se rechazan sin derivar nada, para que un archivo malicioso no haga trabajar a la app.
- **Errores con mensaje fijo, sin `cause`:** así ni la contraseña ni la clave pueden llegar a un log por accidente.
- **Sin límite de intentos fuera de la app:** quien se lleve el archivo puede probar contraseñas por su cuenta. Lo que protege es el costo de cada intento y el largo mínimo de la contraseña.
- **Sin dependencias nuevas:** todo sale de `node:crypto`, como dijo el ADR 0002.

## 6. Qué podría romperse

- **El tiempo de scrypt:** 320 a 445 ms en las pruebas, pero 800 a 1284 ms dentro de Electron con la máquina ocupada. El umbral es 1,5 s. Se vuelve a medir en la computadora limpia de T-49; el plan B es `N = 2^16`.
- **Se pierde la contraseña y el código a la vez:** nadie puede recuperar los datos. Es un riesgo aceptado y las pantallas lo van a avisar (T-45).
- **Bloqueo real de Windows, disco lleno real y corte de energía:** solo se simularon.
- **Los parámetros no van dentro del dato asociado:** alterarlos da «contraseña incorrecta» y no «archivo dañado». Solo se puede hacer con acceso de escritura al archivo.
- **Contraseñas con emoji de banderas con etiquetas o ZWNJ del farsi** se rechazan (U+200D solo se acepta entre dos emoji).
- El PR pasó de las 400 líneas (unas 450 sin pruebas); Gabriel lo aceptó.

## 7. Autoevaluación

1. ¿Por qué el archivo guarda la clave cifrada dos veces y no una sola?
2. ¿Para qué sirve el `keyId` dentro del dato asociado de cada sobre?
3. ¿Qué garantiza que un corte a mitad de la escritura no deje el archivo de clave a medias?

**Respuestas**

1. Porque hay dos formas de abrirlo, la contraseña y el código. Cada una tiene su sobre con la misma clave de la base. Si se olvida la contraseña, el código abre el otro sobre y se vuelve a cifrar con una contraseña nueva, sin tocar los datos.
2. Ata cada sobre a su archivo y a su tipo. Un sobre copiado de otro archivo, o el del código puesto en el lugar del de la contraseña, falla al abrirse aunque los secretos sean correctos.
3. Que se escribe a un `.parcial`, se fuerza al disco y se renombra en un solo paso sobre `datos.db.clave`. Si algo falla antes del renombre, el archivo anterior queda intacto.
