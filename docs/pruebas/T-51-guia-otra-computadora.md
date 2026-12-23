# T-51 — Guía paso a paso para restaurar en otra computadora física

Estado: **guía lista, ensayo sin empezar**. Depende de T-49 (instalador candidato). Necesita una segunda computadora física con Windows; una máquina virtual no cierra la tarea (ficha de arranque, D15 y D30 asumen hardware real para la prueba de restauración).

Esta guía la sigue Gabriel (o quien haga la prueba) en la segunda computadora. No requiere programar.

## Qué hace falta antes de empezar

1. Una segunda computadora con Windows 10 u 11, sin la app CoachDesk instalada, **sin internet** (para probar el criterio "sin internet" de la ficha de arranque).
2. El instalador candidato: `coachapp-instaladores/0.1.1/CoachDesk Setup 0.1.1.exe` (o el candidato más nuevo si T-62/T-63/T-58/T-66/T-59/T-64 ya generaron uno — ver T-52, que obliga a generar un candidato nuevo con esos cambios).
3. Una copia de respaldo **cifrada**, con datos ficticios, hecha en la computadora de desarrollo (una de las que ya existen en la carpeta de respaldo del conjunto ficticio, o una nueva con `npm run dev:ficticio` + Respaldo + "Respaldar ahora").
4. Un medio para llevar esa copia a la segunda computadora: USB o carpeta de red. **No uses un servicio en la nube si la prueba es "sin internet".**
5. La contraseña y el código de recuperación que se usaron para cifrar esa copia (anotados aparte, nunca en la misma USB que la copia).

## Pasos

### A. Instalar en la computadora limpia

1. Copiá el instalador y la copia de respaldo a la USB.
2. En la segunda computadora, desconectá el cable de red o apagá el wifi.
3. Ejecutá el instalador. Windows va a advertir que el instalador no está firmado (SmartScreen); seguí con "Más información" → "Ejecutar de todas formas". Anotá el texto exacto del aviso para la guía del coach (T-53).
4. Abrí CoachDesk. Tiene que pedir crear una contraseña nueva (es una instalación limpia, sin datos).

### B. Crear la contraseña de esta computadora

5. Creá una contraseña nueva de al menos 10 caracteres (puede ser cualquiera, es solo para esta prueba) y guardá el código de recuperación que te muestra.
6. Elegí una carpeta de respaldo (puede ser cualquiera en esta computadora; no importa para la prueba).

### C. Restaurar la copia traída de afuera

7. Andá a la pantalla "Respaldo" → sección "Restaurar una copia".
8. Hacé clic en **"Buscar otra copia…"** y elegí el archivo `.db` que trajiste en la USB (junto con su archivo `.clave`, que tiene que estar en la misma carpeta).
9. La app va a pedir la contraseña o el código de recuperación **de la copia** (no la que acabás de crear en el paso 5). Probá primero con la contraseña original.
10. Confirmá "Restaurar y reiniciar". La app se reinicia y te deja entrar con la contraseña **original** (la de la copia restaurada, no la del paso 5).
11. Repetí los pasos 7 a 10 una segunda vez, pero en el paso 9 usá el **código de recuperación** en lugar de la contraseña, para probar las dos formas de abrir una copia ajena.

### D. Comprobar que no se perdió nada

12. Anotá antes de empezar (en la computadora de desarrollo) los mismos "totales de control" que usa T-50: contactos por etapa, cobros por estado y montos, membresías y planes, los cinco datos del dashboard.
13. Después de restaurar en la computadora limpia, compará esos totales. Tienen que ser idénticos.

### E. Casos de falla (si hay tiempo)

14. Repetí el paso 8 con la contraseña equivocada: la app tiene que rechazarla sin borrar ni dañar nada, y dejar reintentar.
15. Repetí el paso 8 llevando solo el archivo `.db` **sin** su `.clave`: anotá qué dice la app (tiene que ser un mensaje claro, no un error crudo).
16. Confirmá que todo el recorrido (A a D) funcionó sin conexión a internet en ningún momento.

## Qué anotar como evidencia

- Capturas de pantalla de los pasos 3 (aviso de Windows), 9 (pedido de contraseña/código) y 10 (confirmación).
- Los totales de control del paso 12 y 13, lado a lado.
- Cualquier mensaje que no se entienda o que tarde demasiado: es insumo directo para la guía del coach (T-53).

## Qué no prueba esta guía

- No prueba actualizar de una versión a otra en la segunda computadora (eso es T-50, en la computadora de desarrollo).
- No prueba licencia ni activación (D17, pendiente).
- No prueba con datos reales: siempre datos ficticios, nunca el archivo de un coach real.

## Resultado esperado para cerrar T-51

Los tres pasos del objetivo de la ficha de arranque: instalar limpio, restaurar con contraseña y restaurar con código, los dos sin perder datos y sin internet. Si algo falla, se anota como hallazgo y T-51 no se marca lista hasta corregirlo o decidir que es un límite conocido.
