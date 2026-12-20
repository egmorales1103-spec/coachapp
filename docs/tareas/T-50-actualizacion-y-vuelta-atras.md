# Ficha de tarea — T-50: ensayar una actualización con datos y la vuelta atrás

Estado: **propuesta, pendiente de aprobación de Gabriel** · CRM: CD-T-50 en `docs/plan_crm.json` (se actualiza al aprobar) · Cierre · Tamaño M · Verificador: **sí** · Revisión humana: **sí** (migración y restauración) · Depende de: T-49 y T-65

Actualizada el 20 dic 2026 después de T-65: parte del candidato 0.1.1, las versiones de ensayo pasan a 0.1.2 y cambia cómo se lanza el paquete en las pruebas.

**Aprobar la decisión 1 es aprobar una migración de ensayo** que nunca se integra a `main`. No agrega dependencias. Todo se hace con el conjunto ficticio.

## Objetivo

Comprobar lo que promete la ficha de arranque: «Volver es reinstalar la versión anterior y restaurar esa copia».
- Se instala una versión nueva que cambia la base.
- Se comprueba que no se pierde nada.
- Se vuelve a la versión anterior.

Deja escritos los pasos que T-53 le dará al coach.

## Lo que hay que saber antes

- **Todavía no hay con qué ensayar.** Todos los instaladores guardados, de 0.1.0 a 0.1.1, tienen la misma versión de base: 4. Entre ellos no corre ninguna migración, así que tampoco se crea la copia previa. Por eso hace falta una versión de ensayo con una migración 5.
- **La versión anterior no puede restaurar sola.** Si los datos quedaron en la versión 5, 0.1.1 muestra «Tus datos fueron guardados por una versión más nueva…» y se cierra, sin llegar a la pantalla de Respaldo. Para volver atrás hay que **apartar un archivo a mano** antes de abrir. Hoy eso no está escrito en ningún lado.
- **Desde T-65 ya no sirve la forma de lanzar el paquete de T-42.** Agregar `resources\app` o correr el `.exe` como Node no funciona en 0.1.1. Para no tocar `%APPDATA%`, el ensayo automático lanza el `.exe` con `USERPROFILE` apuntando a una carpeta temporal, como se hizo al verificar T-65.
- **No hay computadora limpia.** El ensayo real se hace en la computadora de Gabriel, con la advertencia de T-49 (decisión 5).

## Punto de entrada

- `src/main/db/migrations/index.ts` y `src/main/db/open.ts`: la copia previa y la migración.
- `src/main/security/startup-state.ts`: qué pasa si está el archivo de clave pero no la base.
- `src/main/restore/`: restaurar desde la lista de copias.
- `docs/pruebas/T-65-cerrar-modo-de-depuracion.md`: cómo lanzar el paquete con una carpeta temporal.
- Archivo nuevo: `docs/pruebas/T-50-actualizacion-y-vuelta-atras.md`.

## Alcance

Entra:
1. **Tres instaladores**

   | Versión | Qué es | Base |
   |---|---|---|
   | `0.1.1` | El candidato de T-65, sin regenerar. Hace de «versión anterior» | 4 |
   | `0.1.2-ensayo.1` | El mismo código más una migración 5 que funciona | 5 |
   | `0.1.2-ensayo.2` | El mismo código más una migración 5 que falla a la mitad | 4 (se deshace) |

   - La migración 5 agrega una columna a `contacts` y la llena en las filas existentes, así toca datos y no solo crea algo vacío.
   - La que falla hace lo mismo y lanza un error al final.
   - Las de ensayo salen de `main` con los fusibles de T-65.
2. **Ensayo automático**, por el implementador: los tres paquetes en una carpeta temporal, sin tocar `%APPDATA%`.
3. **Ensayo con los instaladores reales**, por Gabriel.
4. **Los pasos de vuelta atrás**, redactados para alguien que no programa y probados tal como están escritos.

No entra:
- Integrar la migración 5 o subir la rama de ensayo.
- Cambiar la app para que la vuelta atrás sea automática. Si el ensayo muestra que los pasos a mano no son razonables, se propone una tarea.
- Actualizar desde una versión sin cifrado: ningún coach tendrá esos datos (ADR 0002).
- Las actualizaciones automáticas (D17) y restaurar en otra computadora (T-51).
- Corregir fallas: cada una va en su propia tarea y obliga a generar un candidato nuevo.

## Recorrido

Se hace **completo en el mismo día**. Si cambia la fecha, la app genera cobros y los totales dejan de ser comparables.

### A. Preparar
0. Copiar la carpeta `%APPDATA%\coachapp` entera a otro lado y después apartarla, para empezar sin datos. Ahí quedan los datos de la prueba manual de T-65.
1. Con `0.1.1` instalada:
   - crear la contraseña;
   - elegir la carpeta de respaldo;
   - restaurar el conjunto ficticio con «Buscar otra copia…».
2. Anotar los **totales de control**:
   - contactos por etapa;
   - cobros por cobrar, vencidos, pagados y anulados, con sus montos;
   - membresías y planes;
   - los cinco datos del dashboard;
   - la ficha de tres contactos.

### B. Actualizar
3. Cerrar la app e instalar `0.1.2-ensayo.1` encima, sin desinstalar.
4. Abrir con la misma contraseña. Los totales son iguales.
5. En la carpeta de datos hay una copia `datos.db.desde-v4-<fecha>.bak` **con su `.clave`**.
6. Registrar algo nuevo: un contacto «Posterior a la actualización» y un pago.

### C. Volver atrás
7. Cerrar la app e instalar `0.1.1` encima. Al abrir y poner la contraseña, avisa que los datos son de una versión más nueva y no modifica nada.
8. **Apartar** `datos.db`, y también `datos.db-wal` y `datos.db-shm` si están, a una carpeta nueva. **No se borran y no se toca `datos.db.clave`.**
9. Abrir `0.1.1` con la misma contraseña: entra vacía.
10. En Respaldo, restaurar la copia previa a la actualización. La app se reinicia.
11. Los totales son los del paso 2. El contacto y el pago del paso 6 no están.

### D. Actualización que falla
12. Con `0.1.1` y los datos del paso 11, instalar `0.1.2-ensayo.2` y abrir. Avisa que no pudo actualizar, que los datos quedaron como estaban y que se guardó una copia.
13. Abrirla dos veces más y anotar cuántas copias se acumulan.
14. Reinstalar `0.1.1` y abrir. Los totales siguen iguales **sin restaurar nada**.

## Criterios de aceptación

Caso normal
- Los 15 pasos (del 0 al 14) pasan dos veces: en el ensayo automático y con los instaladores reales.
- Los totales de los pasos 2, 4, 11 y 14 son idénticos.
- Todas las copias y bases que quedan en la carpeta de datos están cifradas: no se abren sin clave.
- En una segunda carpeta temporal, con otra clave, la copia previa abre con su contraseña y, por separado, con su código de recuperación.
- Otra persona, o Gabriel sin ayuda, completa la vuelta atrás leyendo solo los pasos escritos.

Dato inválido o faltante
- Saltarse el paso 8: la app avisa, no daña nada y se puede retomar.
- Copia previa sin su `.clave`, en la misma instalación: se anota si abre, porque la clave es la misma.
- Copia previa dañada (en una copia de prueba): no se puede restaurar, los datos actuales no cambian y el mensaje es claro.
- Elegir por error una copia diaria hecha por la versión nueva: aparece como de una versión más nueva y no se restaura.
- Contraseña cambiada con el código de recuperación **entre** la actualización y la vuelta atrás: se puede volver con la contraseña nueva.

Servicio externo caído
- Sin espacio para la copia previa: la actualización no empieza y los datos quedan en la versión 4.
- `datos.db` abierto en otro programa al actualizar: el mensaje es claro, nada queda a medias y al reintentar funciona.
- Cerrar la app a la fuerza durante la migración: al reabrir, los datos están completos, en la versión 4 o en la 5.
- La actualización que falla (parte D) deja una línea en `errores.log` sin datos personales ni rutas (T-47).
- Todo el recorrido se hace sin internet.

## Verificación

- El implementador entrega el guion del ensayo automático y su salida real, con los totales en cada punto.
- El **verificador** parte de la ficha, repite el recorrido con su propio guion e intenta perder datos: cambia el orden, repite pasos, corta a la mitad.
- Gabriel hace el recorrido real y compara los totales.
- Para medir pantallas, se trae la ventana al frente y se copia la pantalla real. Una captura de una ventana tapada sale en blanco aunque la app esté bien (ver `docs/pruebas/T-65-estado-ventana-en-blanco.md`).

## Entrega

- Rama local `ensayo/t-50-migracion-5`, **sin push ni PR**. Su diff va dentro del documento de evidencia, para poder repetir el ensayo.
- Un solo PR, rama `docs/ensayo-vuelta-atras`, con la evidencia, los pasos de vuelta atrás y el plan al día. Sin cambios en `src/`.
- Al cerrar, Gabriel aprueba el borrado de los instaladores de ensayo y de las carpetas de datos que tocaron.
- Antes del merge, Gabriel explica por qué la copia previa se hace antes de migrar y por qué se aparta la base en vez de borrarla. Apunte con los conceptos nuevos.

## Decisiones de diseño (pendientes de aprobación)

1. **Migración 5 de ensayo que nunca se integra.**
   - Recomendado: **sí**. Es la única forma de ejercitar con instaladores reales la copia previa cifrada y la base «más nueva».
   - Alternativa: esperar a la primera migración real. La vuelta atrás se probaría por primera vez cuando ya importa.
2. **Cómo se vuelve atrás.**
   - Recomendado: **apartar la base y restaurar desde la pantalla Respaldo** (pasos 8 a 10). Usa el motor ya verificado, que comprueba la copia.
   - Alternativa: renombrar a mano la copia `.bak` como `datos.db`. Son menos pasos, pero no se comprueba nada, y como Windows oculta las extensiones es fácil equivocarse. Se prueba igual, como plan B de soporte.
3. **Incluir la actualización que falla.**
   - Recomendado: **sí** (parte D). Es el caso más probable en que un coach necesite volver.
   - Alternativa: confiar en las pruebas automáticas de T-05 y T-06, que no usan instaladores.
4. **La copia diaria vacía.** Entre los pasos 9 y 10 la app está vacía. Si ese día no había copia diaria, guarda una vacía, que ocupa uno de los 10 lugares.
   - Recomendado: **comprobarlo y documentarlo**, porque al día siguiente se corrige sola.
   - Alternativa: no respaldar una base sin datos. Es un cambio de regla (D1) y va en otra tarea.
5. **Dónde hace Gabriel el ensayo real.**
   - Recomendado: **en su computadora, con `%APPDATA%\coachapp` copiada y apartada antes** (paso 0), y con la misma advertencia de T-49. Cuando haya una computadora limpia se repite junto con T-51.
   - Alternativa: esperar a tener una computadora limpia. T-50 y T-53 quedarían frenadas sin fecha.

## Riesgos

- **Que una versión de ensayo llegue a datos que importan.** Dejaría la base en una versión 5 que la futura migración 5 real creería ya aplicada. Por eso:
  - el nombre dice `ensayo` y la rama no se sube;
  - el paso 0 aparta los datos;
  - al cerrar se borra todo.
- **Que los pasos a mano confundan al coach.** `AppData` está oculta en Windows. Si al probarlos cuesta, se propone una tarea para que la app ofrezca la vuelta atrás.
- **Que el instalador no deje poner una versión menor encima de una mayor** (`0.1.1` sobre `0.1.2-ensayo.1`). No está comprobado con este instalador. Si pasa, los pasos agregan «desinstalar primero», que conserva los datos (T-49, paso 10).
- **Los números de versión de ensayo.** `0.1.2-ensayo.1` es menor que un futuro `0.1.2`, así que el próximo candidato real se instala encima sin problema.
- **Comparar totales de días distintos.** Se evita haciendo todo el mismo día.

## Preguntas para Gabriel

1. ¿Aprobás las 5 decisiones recomendadas, incluida la migración de ensayo (decisión 1)?
