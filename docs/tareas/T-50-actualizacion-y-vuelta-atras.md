# Ficha de tarea — T-50: ensayar una actualización con datos y la vuelta atrás

Estado: **propuesta, pendiente de aprobación de Gabriel** · CRM: CD-T-50 en `docs/plan_crm.json` (se actualiza al aprobar) · Cierre · Tamaño M · Verificador: **sí** · Revisión humana: **sí** (migración y restauración) · Depende de: T-49

Tercera de tres fichas en orden: [T-47](T-47-registro-local-de-errores.md) → [T-49](T-49-instalador-candidato.md) → **T-50**.

**Aprobar la decisión 1 es aprobar una migración de ensayo** que nunca se integra a `main`. No agrega dependencias. Todo se hace con el conjunto ficticio.

## Objetivo

Comprobar lo que promete la ficha de arranque: «Volver es reinstalar la versión anterior y restaurar esa copia». Se instala una versión nueva que cambia la base, se verifica que no se pierde nada, y después se regresa a la anterior. Deja escritos los pasos que T-53 dará al coach.

## Lo que hay que saber antes

- **No hay con qué ensayar todavía.** Los instaladores guardados desde T-42 y el candidato tienen la misma versión de base (4). Entre ellos no corre ninguna migración, así que tampoco se crea la copia previa. Por eso hace falta una versión de ensayo con una migración 5.
- **La versión anterior no puede restaurar sola.** Si los datos quedaron en la versión 5, el candidato muestra «Tus datos fueron guardados por una versión más nueva…» y se cierra; no se llega a la pantalla de Respaldo. La vuelta atrás necesita **apartar un archivo a mano** antes de abrir. Hoy eso no está escrito en ningún lado.

## Punto de entrada

- `src/main/db/migrations/index.ts` y `src/main/db/open.ts`: copia previa y migración.
- `src/main/security/startup-state.ts`: qué pasa si está el archivo de clave pero no la base.
- `src/main/restore/`: restaurar desde la lista de copias.
- `docs/pruebas/T-42-cifrado-empaquetado.md`: cómo lanzar el paquete con una carpeta temporal.
- Archivo nuevo: `docs/pruebas/T-50-actualizacion-y-vuelta-atras.md`.

## Alcance

Entra:
1. **Tres instaladores**

   | Versión | Qué es | Base |
   |---|---|---|
   | `0.1.0` | El candidato de T-49, sin regenerar: hace de «versión anterior» | 4 |
   | `0.1.1-ensayo.1` | El mismo commit más una migración 5 que funciona | 5 |
   | `0.1.1-ensayo.2` | El mismo commit más una migración 5 que falla a la mitad | 4 (se deshace) |

   La migración 5 agrega una columna a `contacts` y la llena en las filas existentes, para que toque datos y no solo cree algo vacío. La que falla hace lo mismo y lanza un error al final.
2. **Ensayo automático**, por el implementador: los tres paquetes en una carpeta temporal, sin tocar `%APPDATA%`.
3. **Ensayo con los instaladores reales**, por Gabriel, en la computadora limpia de T-49.
4. **Los pasos de vuelta atrás** redactados para alguien que no programa, probados tal como están escritos.

No entra:
- Integrar la migración 5 o subir la rama de ensayo.
- Cambiar la app para que la vuelta atrás sea automática. Si el ensayo muestra que los pasos a mano no son razonables, se propone una tarea.
- Actualizar desde una versión sin cifrado: ningún coach tendrá esos datos (ADR 0002).
- Actualizaciones automáticas (D17) y restaurar en otra computadora (T-51).
- Corregir fallas: cada una va en su tarea y obliga a un candidato nuevo.

## Recorrido

Se hace **completo el mismo día**: si cambia la fecha, la app genera cobros y los totales dejan de ser comparables.

### A. Preparar
1. Instalar `0.1.0`, crear la contraseña, elegir la carpeta de respaldo y restaurar el conjunto ficticio con «Buscar otra copia…».
2. Anotar los **totales de control**: contactos por etapa; cobros por cobrar, vencidos, pagados y anulados con sus montos; membresías; planes; los cinco datos del dashboard; y la ficha de tres contactos.

### B. Actualizar
3. Cerrar la app e instalar `0.1.1-ensayo.1` encima, sin desinstalar.
4. Abrir con la misma contraseña. Los totales son iguales.
5. En la carpeta de datos hay una copia `datos.db.desde-v4-<fecha>.bak` **con su `.clave`**.
6. Registrar algo nuevo: un contacto «Posterior a la actualización» y un pago.

### C. Volver atrás
7. Cerrar la app e instalar `0.1.0` encima. Al abrir y poner la contraseña, avisa que los datos son de una versión más nueva y no modifica nada.
8. **Apartar** `datos.db` (y `datos.db-wal` y `datos.db-shm`, si están) a una carpeta nueva. **No se borran y no se toca `datos.db.clave`.**
9. Abrir `0.1.0` con la misma contraseña: entra vacía.
10. En Respaldo, restaurar la copia previa a la actualización. La app se reinicia.
11. Los totales son los del paso 2. El contacto y el pago del paso 6 no están.

### D. Actualización que falla
12. Con `0.1.0` y los datos del paso 11, instalar `0.1.1-ensayo.2` y abrir: avisa que no pudo actualizar, que los datos quedaron como estaban y que se guardó una copia.
13. Abrirla dos veces más y anotar cuántas copias se acumulan.
14. Reinstalar `0.1.0` y abrir: los totales siguen iguales **sin restaurar nada**.

## Criterios de aceptación

Caso normal
- Los 14 pasos pasan dos veces: ensayo automático y con instaladores reales.
- Los totales de los pasos 2, 4, 11 y 14 son idénticos.
- Todas las copias y bases que quedan en la carpeta de datos están cifradas: no se abren sin clave.
- En una segunda carpeta temporal, con otra clave, la copia previa abre con su contraseña y, por separado, con su código de recuperación.
- Otra persona, o Gabriel sin ayuda, completa la vuelta atrás leyendo solo los pasos escritos.

Dato inválido o faltante
- Saltarse el paso 8: la app avisa y no daña nada; se puede retomar.
- Copia previa sin su `.clave`, en la misma instalación: se anota si abre, porque la clave es la misma.
- Copia previa dañada (en una copia de prueba): no se puede restaurar, los datos actuales no cambian y el mensaje es claro.
- Elegir por error una copia diaria hecha por la versión nueva: aparece como de una versión más nueva y no se restaura.
- Contraseña cambiada con el código de recuperación **entre** la actualización y la vuelta atrás: se puede volver con la contraseña nueva.

Servicio externo caído
- Sin espacio para la copia previa: la actualización no empieza y los datos quedan en la versión 4.
- `datos.db` abierto en otro programa al actualizar: mensaje claro, nada a medias y al reintentar funciona.
- Cerrar la app a la fuerza durante la migración: al reabrir, los datos están completos en la versión 4 o en la 5.
- Todo el recorrido se hace sin internet.

## Verificación

- El implementador entrega el guion del ensayo automático y su salida real, con los totales en cada punto.
- El **verificador** parte de la ficha, repite el recorrido con su propio guion e intenta perder datos: otro orden, repetir pasos, cortar a la mitad.
- Gabriel hace el recorrido real y compara los totales.
- Antes de instalar en cualquier computadora: comprobar que `%APPDATA%\coachapp` no tiene datos que importen y, si tiene, copiar la carpeta.

## Entrega

- Rama local `ensayo/t-50-migracion-5`, **sin push ni PR**. Su diff va dentro del documento de evidencia, para poder repetir el ensayo.
- PR único, rama `docs/ensayo-vuelta-atras`: evidencia, pasos de vuelta atrás y plan al día. Sin cambios en `src/`.
- Al cerrar, Gabriel aprueba el borrado de los instaladores de ensayo y de las carpetas de datos que tocaron.
- Antes del merge, Gabriel explica por qué la copia previa se hace antes de migrar y por qué se aparta la base en vez de borrarla. Apunte con conceptos nuevos.

## Decisiones de diseño (pendientes de aprobación)

1. **Migración 5 de ensayo que nunca se integra.** Recomendado: **sí**. Es la única forma de ejercitar la copia previa cifrada y la base «más nueva» con instaladores reales. Alternativa: esperar a la primera migración real; la vuelta atrás se probaría por primera vez cuando ya importa.
2. **Cómo se vuelve atrás.** Recomendado: **apartar la base y restaurar desde la pantalla Respaldo** (pasos 8 a 10). Usa el motor ya verificado, que comprueba la copia. Alternativa: renombrar a mano la copia `.bak` como `datos.db`; son menos pasos, pero no se comprueba nada, y Windows oculta las extensiones, así que es fácil equivocarse. Se prueba también, como plan B de soporte.
3. **Incluir la actualización que falla.** Recomendado: **sí** (parte D). Es el caso más probable en que un coach necesite volver. Alternativa: confiar en las pruebas automáticas de T-05 y T-06, que no usan instaladores.
4. **La copia diaria vacía.** Entre los pasos 9 y 10 la app está vacía, y si ese día no había copia diaria guarda una vacía, que ocupa una de las 10. Recomendado: **comprobarlo y documentarlo**, porque al día siguiente se corrige sola. Alternativa: no respaldar una base sin datos; es un cambio de regla (D1) y va en otra tarea.

## Riesgos

- **Que una versión de ensayo llegue a datos que importan.** Dejaría la base en una versión 5 que la futura migración 5 real creería ya aplicada. Por eso el nombre dice `ensayo`, no se sube y se borra al cerrar.
- **Que los pasos a mano confundan al coach.** `AppData` está oculta en Windows. Si al probarlos cuesta, se propone una tarea para que la app ofrezca la vuelta atrás.
- **Que el instalador no deje poner una versión menor encima de una mayor.** No está comprobado con este instalador; si pasa, los pasos agregan «desinstalar primero», que conserva los datos (T-49, paso 10).
- **Comparar totales de días distintos.** Se evita haciendo todo el mismo día.

## Preguntas para Gabriel

1. ¿Aprobás las 4 decisiones recomendadas, incluida la migración de ensayo (decisión 1)?
