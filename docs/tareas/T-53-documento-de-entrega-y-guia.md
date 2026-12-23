# Ficha de tarea — T-53: documento de entrega y guía del coach

Estado: **propuesta, pendiente de aprobación de Gabriel · queda como referencia para más adelante** · CRM: CD-T-53 en `docs/plan_crm.json` (se actualiza al aprobar) · Cierre · Tamaño S · Verificador independiente: **no** (plan: documentos) · Revisión humana: **sí** (explica respaldo, restauración y pérdida de contraseña) · Depende de: T-50, T-51 y T-52

**Esta sesión entrega solo la ficha. No hay implementación, y todavía no puede haberla:** sus tres dependencias están sin integrar. T-50 (actualización y vuelta atrás) y T-51 (restaurar en otra computadora) ni siquiera empezaron, y T-52 espera un candidato nuevo. La guía se escribe **con los pasos que esas tres tareas dejan probados**; escribirla antes sería inventar instrucciones que nadie siguió. Por eso esta ficha sirve de referencia: define qué va a contener, qué decisiones hacen falta y qué preguntas quedan abiertas.

No crea migraciones, no agrega dependencias y no toca `src/`.

## Objetivo

Dos documentos:

1. **Documento de entrega** (para Master Solution): qué versión se entrega, qué hace y qué no, qué quedó sin probar, dónde está la evidencia y cómo se vuelve atrás. Es lo que el manual pide para cerrar.
2. **Guía del coach** (para quien usa la app): instalación, uso del día a día, respaldo, qué hacer si pierde la contraseña, cómo volver a la versión anterior y cómo pedir soporte. Escrita para alguien que no programa, sin jerga.

**Qué no resuelve:** no es un manual de todas las pantallas ni un video. No reemplaza la ficha de arranque ni los ADR, que son documentos internos.

## Antes de empezar

| Dependencia | Qué le aporta a la guía | Estado |
|---|---|---|
| T-50 | Los pasos exactos de la vuelta atrás, probados tal como están escritos | Sin empezar; ficha propuesta |
| T-51 | Los pasos para restaurar en otra computadora, con contraseña y con código | Sin empezar |
| T-52 | Qué flujos funcionan, qué límites conocidos hay y qué quedó sin probar | Espera un candidato nuevo |
| T-49 | Versión, huella y commit del instalador que se entrega, y su advertencia | Cerrada **con advertencia** |
| T-47 | Dónde está `errores.log` y qué se le pide al coach cuando algo falla | Integrada |

## Punto de entrada

- `docs/ficha_arranque.md`: alcance, lo que queda fuera y los flujos.
- `docs/pruebas/`: evidencia de T-49, T-50, T-51 y T-52.
- `docs/adr/0002-proteccion-de-datos.md`: por qué sin contraseña y sin código los datos se pierden.
- `docs/plan.md`: límites conocidos sin tarea, que la guía tiene que anticipar.
- Archivos nuevos: `docs/entrega/documento-de-entrega.md` y `docs/entrega/guia-del-coach.md` (decisión 1).

## Alcance

### A. Documento de entrega

1. Qué se entrega: nombre, versión, commit, huella SHA-256 del instalador y fecha.
2. Qué hace: los siete flujos de la ficha, en una línea cada uno.
3. Qué **no** hace: pasarela de pago, facturación, correos, multiusuario, nube, datos de salud (D18) y lo que la ficha deja para después.
4. Qué quedó sin probar y por qué: la advertencia de T-49 (sin computadora limpia ni sin internet) y lo que T-50 a T-52 hayan dejado abierto.
5. Límites conocidos sin tarea, tomados del plan, en palabras del coach.
6. Cómo se vuelve atrás (resumen) y dónde están los pasos completos.
7. Dónde está la evidencia y quién aprobó qué.
8. Lo que falta para un coach real: D32 (Ley 8968) y T-48, y D17 (licencia, actualizaciones y firma).

### B. Guía del coach

| Sección | Qué dice |
|---|---|
| Instalar | Dónde está el instalador, que Windows va a advertir porque no está firmado y qué se ve en ese aviso, cómo seguir, y que no hace falta ser administrador |
| La primera vez | Crear la contraseña (mínimo 10 caracteres), **guardar el código de recuperación fuera de la computadora**, y elegir la carpeta de respaldo |
| El día a día | Agregar un contacto, moverlo de etapa, convertirlo a cliente con su plan, cobrar, registrar el pago, anular con motivo y mandar el recordatorio por WhatsApp |
| Qué necesita internet | Solo el recordatorio. Todo lo demás funciona sin red |
| Respaldo | Dónde se guardan las copias, cada cuánto se hacen, por qué conviene una USB o una carpeta de nube, y qué hacer si la app avisa que no pudo respaldar |
| Restaurar | Cómo recuperar una copia en la misma computadora y en otra (T-51), y que antes de restaurar la app guarda los datos actuales |
| Si pierde la contraseña | Cómo usar el código de recuperación, y **que sin la contraseña y sin el código los datos no se pueden recuperar, por nadie** (D31, ADR 0002) |
| Volver a la versión anterior | Los pasos probados en T-50, con el aviso de que lo registrado después se pierde |
| Si algo falla | Qué se ve en pantalla, dónde está `errores.log`, que no contiene datos de sus clientes y cómo enviarlo |
| Soporte | A quién escribir, por qué medio y qué información mandar (pregunta 1) |
| Sus datos son suyos | La app no manda nada a ningún lado; el archivo vive en su computadora; no se escriben datos de salud en las notas (D18) |

### C. Prueba de la guía

Alguien que no programa, o Gabriel sin ayuda y sin mirar el código, sigue la guía de principio a fin en la app instalada: instala, crea la contraseña, respalda, registra un cobro y un pago, restaura y vuelve atrás. Lo que no se entiende se reescribe (decisión 4).

No entra:
- Ayuda dentro de la app (sería código y una pantalla nueva; se propone aparte si hace falta).
- Cómo se activa la licencia y cómo se actualiza: **bloqueado por D17**. La guía dice que esta versión no se activa ni se actualiza sola, y nada más.
- Consentimiento y derechos de las personas registradas: **bloqueado por D32**. La guía no afirma que la app cumple la Ley 8968.
- Material de venta, precios, video o capturas de marketing.
- Traducir la guía o adaptarla a otro sistema operativo.

## Criterios de aceptación

- **Ningún dato real** en capturas ni ejemplos: nombres, teléfonos y montos inventados.
- Cada paso de la guía fue **ejecutado** en la app instalada antes de escribirse; nada sale de leer el código.
- La guía no promete nada que la app no haga, y lo que no hace está dicho sin rodeos.
- El aviso de «sin la contraseña y sin el código se pierden los datos» aparece en la primera vez **y** en la sección de pérdida de contraseña.
- Sin jerga: ni «migración», ni «canal», ni «IPC», ni «cifrado» sin explicar en una línea.
- La versión, el commit y la huella del documento de entrega coinciden con el instalador que se entrega en T-54.
- Cada «no probado» de T-49 a T-52 aparece en el documento de entrega.

## Verificación

- Prueba de la decisión 4: alguien sigue la guía tal como está escrita y se anota dónde se traba.
- Lectura cruzada contra `docs/ficha_arranque.md`: que no haya una promesa de más ni un flujo de menos.
- Lectura cruzada contra los límites conocidos del plan.
- Sin verificador independiente (plan: documentos). Lo revisa Gabriel como PM.

## Entrega

- Un PR, rama `docs/documento-de-entrega`, con los dos documentos y el plan al día. Sin cambios en `src/`.
- Resumen con qué se probó de la guía y qué quedó anotado como límite.
- Al cerrar: T-53 en el plan y en el CRM. Habilita T-54.

## Decisiones de diseño (pendientes de aprobación)

1. **Dos archivos Markdown en `docs/entrega/`.** Recomendado: **sí**: viajan con el repo, se versionan y se leen en cualquier parte. Para el coach se imprime a PDF desde el navegador, sin herramientas nuevas (presupuesto casi nulo, D16). Alternativa: un PDF armado con otra herramienta; se ve mejor y queda fuera del control de versiones.
2. **Guía corta y una sola.** Recomendado: **una guía de pocas páginas con las secciones de arriba**, ordenada por lo que el coach hace primero. Alternativa: un manual por pantalla; nadie lo lee y envejece con cada cambio.
3. **Qué tono.** Recomendado: **segunda persona, frases cortas, sin jerga**, igual que los mensajes de la app. Las palabras técnicas que no se pueden evitar («respaldo», «restaurar») se explican una vez.
4. **Probar la guía con alguien que no programa.** Recomendado: **sí**, aunque sea una sola persona. Es la única forma de saber si los pasos de la vuelta atrás se entienden. Alternativa: que la pruebe Gabriel; conoce la app y se saltea lo que falta.
5. **Capturas.** Recomendado: **pocas y solo donde el texto no alcanza** (el aviso de Windows al instalar, la pantalla de la contraseña, la de restaurar). Cada captura envejece con la app. Alternativa: capturas de todo; dobla el trabajo de mantenimiento.
6. **Dónde se dice que la app no está firmada.** Recomendado: **en la sección de instalación, con el texto exacto del aviso de Windows**, para que el coach no crea que es un virus. Alternativa: omitirlo; el coach se asusta y llama.

## Riesgos

- **Escribirla antes de que los pasos estén probados.** Es el riesgo principal y por eso T-53 va después de T-50, T-51 y T-52. Una instrucción de vuelta atrás mal escrita hace perder datos.
- **Que envejezca.** Cualquier corrección posterior obliga a revisarla. Se mitiga con pocas capturas y con una línea de versión en la primera página.
- **Que prometa de más.** El documento de entrega lista también lo que no se probó; si eso incomoda, se corrige probando, no borrando la línea.
- **Que el coach no guarde el código de recuperación.** La app ya lo advierte (T-45); la guía lo repite dos veces. Más que eso no se puede hacer sin una puerta trasera, que el ADR 0002 descarta.

## Preguntas para Gabriel

1. **¿Cómo es el soporte?** A quién escribe el coach, por qué medio (correo, WhatsApp), en cuánto tiempo se le responde y qué se le pide. No está en la ficha de arranque y es una regla del negocio: la decidís vos.
2. **¿Qué dice la guía sobre la licencia y las actualizaciones?** Depende de **D17**, que sigue pendiente. Propuesta mientras tanto: «esta versión no se activa ni se actualiza sola; las versiones nuevas llegan como un instalador».
3. **¿Entra algo sobre los datos de las personas registradas?** Depende de **D32** (Ley 8968, consentimiento y borrado). Propuesta mientras tanto: decir solo dónde viven los datos y que no salen de la computadora, sin afirmar que se cumple la ley.
4. ¿Aprobás las 6 decisiones recomendadas, en especial la 1 (Markdown, PDF impreso a mano) y la 4 (probar la guía con alguien que no programa)?
5. ¿Hay alguien disponible para esa prueba, o la hacés vos con la advertencia correspondiente?
