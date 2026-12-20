# T-45: las pantallas de contraseña y código

## 1. Qué se construyó
Las pantallas que el coach ve antes de entrar a sus datos: crear la contraseña y anotar el código, desbloquear, recuperar con el código y buscar el archivo de clave si falta.
Todas avisan que, sin la contraseña y sin el código, los datos se pierden.
Solo es interfaz: usa los canales de T-44 sin cambiarlos.

## 2. El flujo al abrir la app
1. `SecurityGate` muestra «Cargando…» y pide el estado con `security:getState`. Si no hay respuesta en 10 segundos, muestra «No se pudo iniciar la app.» con «Reintentar».
2. `screenFor` traduce el estado a una pantalla:
   - `unlock`: desbloquear;
   - `missing-key-file`: falta el archivo de clave;
   - `create` y `protect-existing`: crear la contraseña;
   - `unlocked` y `fictitious`: la app.
3. **Desbloquear:** el coach escribe la contraseña y pulsa «Abrir». El botón pasa a «Comprobando…» y no acepta otro envío.
   - Si la contraseña está mal, se vuelve a pedir el estado, que trae los segundos de espera.
   - Desde el quinto fallo, una cuenta regresiva desactiva el botón.
4. **Crear,** en cuatro pasos:
   1. un aviso de pérdida;
   2. la contraseña, dos veces;
   3. el código en 5 grupos, con «Ya lo anoté en papel»;
   4. reescribir el código completo.

   Recién entonces «Proteger mis datos» llama al canal.
5. **Recuperar** («Olvidé mi contraseña») pide el código actual, una contraseña nueva y un código nuevo, y termina con «Guardar y abrir».
6. Al desbloquear, la puerta muestra `App` y la contraseña se borra del estado de React.

## 3. Archivos
Todos en `src/renderer/src/security/`:
- `SecurityGate.tsx`: la puerta. Pide el estado, elige la pantalla y recuerda si el coach pidió recuperar.
- `UnlockScreen.tsx`: desbloquear, con la cuenta regresiva (`useCountdown`).
- `MissingKeyFileScreen.tsx`: explica qué falta y abre el diálogo para buscar el archivo de clave.
- `CreatePasswordScreen.tsx`, `RecoveryScreen.tsx` y `NewSecretsSteps.tsx`: los pasos de crear y recuperar, que comparten casi todo.
- `PasswordFields.tsx`, `RecoveryCodeDisplay.tsx` y `RecoveryCodeInput.tsx`: piezas compartidas, como el campo con «Mostrar» y el código en grupos.
- `security-view.ts`: textos, límites de espera y funciones puras (`screenFor`, `unlockFailureFrom`, `secondsLeft`, `saveLockAfter`, `withTimeLimit`). Las prueba `tests/security-view.test.ts` sin abrir ninguna ventana.

## 4. Conceptos nuevos
- **Límite de espera en la interfaz (`withTimeLimit`):** envuelve un pedido al proceso principal en una promesa que se rechaza si no llega respuesta a tiempo. Son 10 s para leer el estado y 30 s para desbloquear, porque scrypt tarda. Sin el límite, una pantalla esperaría para siempre.
- **`useRef` contra el doble envío:** el estado de React (`useState`) cambia recién en el siguiente dibujado. Dos clics muy seguidos verían todavía «no está comprobando». Una `ref` cambia en el acto, así que el segundo clic ya la ve marcada y no manda otro pedido.
- **Descartar respuestas viejas:** cada pedido de estado lleva un número (`latestRequest`). Si llegan dos respuestas, solo se usa la del último pedido, aunque llegue primero la otra.
- **Cuenta regresiva con hora de fin:** se guarda *hasta cuándo* está bloqueado, no cuántos segundos quedan. Cada 250 ms se recalcula lo que falta. Si el temporizador se atrasa, el número igual es correcto.
- **Candado tras un guardado dudoso (`saveLockAfter`):** si al crear o recuperar no se sabe si la contraseña quedó guardada, por falta de respuesta o porque no se pudo leer el estado, la pantalla no deja volver ni editar. Solo deja reintentar con los mismos datos. Así no puede quedar guardada una contraseña distinta de la que el coach cree.

## 5. Por qué se hizo así
- **La interfaz no decide nada de seguridad.** El proceso principal valida la contraseña y cuenta los fallos. La pantalla solo muestra lo que él responde. Si la pantalla falla, igual no se entra sin contraseña.
- **El coach reescribe el código antes de guardar.** Es la única forma de saber que lo anotó bien. Un código mal anotado es igual a no tenerlo.
- **Dos PR, T-45a y T-45b,** para revisar cada parte por separado. Gabriel aceptó que cada una pasara de 400 líneas: 627 y 938.
- **Los textos viven en `security-view.ts`,** así las pruebas comparan los mismos mensajes que ve el coach.

## 6. Qué podría romperse
Hay casos menores, anotados en los PR #105 y #107 y sin tarea propia:
- Si se elige un archivo de clave equivocado, no se puede elegir otro sin cerrar la app.
- «Buscando…» no tiene límite de espera.
- Si se recarga la ventana mientras se crea la contraseña y se escribe otra, la que abre es la primera.
- Tras un fallo de cifrado con el estado caído, hacen falta dos «Reintentar».
- El mensaje de disco lleno dice «No se cambió nada» junto al aviso de que la contraseña ya se guardó.

Sin probar: lector de pantalla, recorrido completo solo con teclado y disco lleno real.

## 7. Autoevaluación
1. ¿Por qué `UnlockScreen` usa `isCheckingRef` además de `isChecking` para evitar el doble envío?
2. ¿Por qué la cuenta regresiva guarda la hora de fin y no los segundos que quedan?
3. Si un error en la interfaz mostrara la app sin pedir contraseña, ¿podría el coach ver sus datos?

**Respuestas**
1. Porque el cambio de `useState` se ve recién en el siguiente dibujado. Un segundo clic inmediato lo vería sin marcar. La `ref` cambia en el acto.
2. Porque los temporizadores del navegador se atrasan, por ejemplo con la ventana minimizada. Restando la hora actual a la de fin, el número siempre es correcto.
3. No. Los canales de datos no existen hasta que el proceso principal desbloquea la base (T-44), así que la app no tendría de dónde leer.
