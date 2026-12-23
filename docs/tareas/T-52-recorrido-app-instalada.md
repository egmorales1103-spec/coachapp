# Ficha de tarea — T-52: recorrer los cuatro criterios y los siete flujos en la app instalada

Estado: **propuesta, pendiente de aprobación de Gabriel** · CRM: CD-T-52 en `docs/plan_crm.json` (se actualiza al aprobar) · Cierre · Tamaño M · Verificador independiente: **sí** (plan) · Revisión humana: **sí** (cobros, pagos, respaldo y restauración) · Depende de: T-49 (cerrada **con advertencia**: sin probar en computadora limpia ni sin internet)

**Esta sesión entrega solo la ficha. No hay implementación.** T-52 no puede empezar hasta que exista el instalador candidato que incluya los PR de esta tanda: T-59, T-62, T-63 y T-64, más T-58 y T-66 si Gabriel decide integrarlas antes. Cada una cambia la app y obliga a generar un candidato nuevo; recorrer los flujos con 0.1.1 sería probar algo que ya no se entrega.

Casi no lleva código: el trabajo es recorrer la app instalada y dejar la evidencia. No crea migraciones ni agrega dependencias.

## Objetivo

Comprobar en la app instalada, y no en desarrollo, lo que promete la ficha de arranque: los **cuatro criterios de éxito** (sección 1) y los **siete flujos principales** (sección 3), cada uno en sus tres casos: normal, dato inválido o faltante, y falla externa. Es la prueba que convierte «pasa en CI» en «funciona en la computadora de un coach».

**Qué no resuelve:** no prueba la actualización ni la vuelta atrás (T-50), ni restaurar en otra computadora (T-51). Tampoco corrige nada: cada falla va a su propia tarea y obliga a un candidato nuevo.

## Antes de empezar

- **Un instalador candidato nuevo**, generado después de integrar los PR de esta tanda, guardado con su huella y su commit en `C:\dev\coachapp-instaladores\<versión>\`, como en T-49.
- **Un respaldo ficticio** para restaurar en la app instalada: la app instalada no carga el conjunto ficticio (`COACHDESK_DATOS_FICTICIOS=1` no funciona ahí, y así debe ser, T-49). Los datos de ejemplo entran **restaurando una copia del conjunto ficticio** con «Buscar otra copia…», con su archivo `.clave`.
- **Los totales a mano recalculados para el día de la prueba** (decisión 2). Los del plan valen para «hoy» = 2026-12-07 y en la app real solo coinciden del 1 al 23 de diciembre de 2026.
- **Una memoria USB** para la carpeta de respaldo, y un disco o carpeta pequeña para el caso de disco lleno.
- **Dónde se corre** (decisión 1): sigue sin haber computadora limpia.
- **Pendientes heredados que esta tarea cierra:** la prueba del botón de WhatsApp con WhatsApp real (incluye el caso 1 de T-22), el respaldo con USB real y con OneDrive, y si «Fecha de cierre» se ve como día/mes en un Windows en español.

## Punto de entrada

- `docs/ficha_arranque.md`, secciones 1 y 3: la lista de lo que hay que probar sale de ahí, no se inventa.
- `docs/pruebas/T-49-instalador-candidato.md`: cómo se prueba un paquete y qué quedó sin probar.
- `docs/pruebas/T-65-estado-ventana-en-blanco.md`: cómo medir pantallas sin capturas en blanco.
- Archivo nuevo: `docs/pruebas/T-52-recorrido-app-instalada.md`.

## Alcance

Entra:

### A. Los cuatro criterios de éxito

| # | Criterio | Cómo se comprueba |
|---|---|---|
| 1 | Un lead recorre el pipeline hasta cliente, con plan y membresía, sin volver a escribir sus datos | Crear el contacto a mano, moverlo de etapa, convertirlo y ver su primer cobro, todo sin internet |
| 2 | Abrir la app dos veces el mismo día no duplica cobros | Contar los cobros, cerrar, abrir, volver a contar; repetir cambiando el día de Windows hacia adelante y hacia atrás |
| 3 | Los montos del dashboard coinciden con los cobros y pagos registrados | Comparar los cinco datos con los totales a mano del conjunto ficticio y con la cantidad y el total de «Cobros» |
| 4 | Borrado el archivo de datos, se restaura un respaldo y todo vuelve | Apartar `datos.db` con su `.clave`, restaurar y comparar los totales |

### B. Los siete flujos, con sus tres casos

Cada flujo se recorre con el paso a paso de la ficha y, además, con «si falta un dato», «si falla» y «si se repite», que la ficha ya define por flujo:

1. **Registrar y seguir un contacto** — sin nombre no se guarda; teléfono repetido avisa antes de crear otro.
2. **Convertir a cliente** — sin plan o sin fecha de inicio no continúa; no deja dos membresías activas iguales.
3. **Generar cobros** — una membresía incompleta se omite y se avisa; un solo cobro por membresía y periodo.
4. **Registrar un pago** — sin fecha no se guarda; un cobro pagado no se vuelve a pagar; se corrige anulando con motivo.
5. **Recordar por WhatsApp** — sin teléfono el botón se desactiva y dice por qué; sin internet y sin WhatsApp avisa y no cambia ningún dato.
6. **Ver el dashboard** — sin datos, estado vacío; con error, nada de montos a medias.
7. **Respaldar y restaurar** — sin carpeta elegida lo recuerda al abrir; cada copia lleva su fecha y no pisa otra; antes de restaurar copia los datos actuales.

### C. Las cuatro fallas externas que pide la ficha

| Falla | Cómo se provoca | Dónde se prueba |
|---|---|---|
| Sin internet | Wifi y cable apagados durante todo el recorrido | Todos los flujos |
| Sin WhatsApp | Una cuenta de Windows sin WhatsApp instalado; el enlace cae en el navegador | Flujo 5 |
| Archivo bloqueado | `datos.db` abierto por otro programa que lo toma en exclusiva | Guardar un contacto, pagar, anular, respaldar, restaurar |
| Disco lleno | Carpeta de respaldo en un disco o una USB casi llena | Respaldo diario, copia previa a restaurar, restauración |

### D. La evidencia

`docs/pruebas/T-52-recorrido-app-instalada.md` con: versión y huella del instalador, computadora y Windows usados, fecha de la prueba, resultado por criterio y por flujo (pasa / no pasa / no se pudo probar, con el motivo), capturas sin datos reales, las líneas de `errores.log` que aparecieron con su explicación, y la lista de límites conocidos al cerrar.

No entra:
- Corregir fallas. Cada una se registra y va a su tarea.
- Actualización y vuelta atrás (T-50), restaurar en otra computadora (T-51), documento del coach (T-53).
- Firmar el instalador, licencia y actualizaciones automáticas (D17).
- Probar funciones futuras (rutinas, PDF, progreso) ni la Ley 8968 (D32, T-48).

## Criterios de aceptación

- **Ningún dato real:** nombres, teléfonos, montos y contraseña son inventados. El conjunto ficticio ya lo es.
- Los cuatro criterios pasan en la app instalada, sin internet (salvo lo que la ficha dice que necesita internet: solo el recordatorio).
- Los siete flujos pasan en sus tres casos, y cada «no se pudo probar» queda escrito con su motivo, no omitido.
- `errores.log` al terminar no tiene líneas sin explicación, y ninguna línea contiene nombres, teléfonos, montos ni rutas.
- Los cinco datos del dashboard coinciden con los totales a mano **y** con la cantidad y el total de la pantalla de Cobros, para el mismo día.
- Abrir dos veces el mismo día deja la misma cantidad de cobros; cambiar el día hacia adelante genera lo que falta, una sola vez; un reloj atrasado avisa y no genera.
- Después de restaurar, los totales son idénticos a los de antes de apartar el archivo.
- Las pantallas se ven completas al ancho mínimo de la ventana, si T-64 está integrada.
- Con `COACHDESK_DATOS_FICTICIOS=1` la app instalada **no** carga datos ficticios.

Si falla un paso, T-52 no se cierra: se registra, se corrige en otra tarea, se sube la versión y **se repite el recorrido completo** con el candidato nuevo.

## Verificación

- El recorrido lo hace Gabriel, porque hace falta la computadora y la app instalada. El planificador entrega la lista lista para marcar.
- **Verificador independiente**, con solo la ficha: arma su propio recorrido, busca que el dashboard y la lista de cobros difieran, intenta duplicar un cobro, pagar dos veces, anular un cobro pagado y restaurar una copia dañada.
- Para medir pantallas se trae la ventana al frente; una captura de una ventana tapada sale en blanco aunque la app esté bien.
- Las comparaciones de totales se escriben en céntimos y en cantidad, no «se ve bien».

## Entrega

- Un PR, rama `docs/recorrido-app-instalada`, con la evidencia y el plan al día. Sin cambios en `src/`.
- Resumen con el resultado por criterio y por flujo, los límites conocidos y los bloqueos.
- El instalador no se sube al repo.
- Al cerrar: T-52 en el plan y en el CRM. Habilita T-53.

## Decisiones de diseño (pendientes de aprobación)

1. **Dónde se corre el recorrido.** Recomendado: **en la computadora de Gabriel, con `%APPDATA%\coachapp` copiada y apartada antes**, y con la advertencia heredada de T-49 escrita en la evidencia. Cuando haya una computadora limpia se repite junto con T-51. Alternativa: esperar a esa computadora; T-52, T-53 y T-54 quedarían frenadas sin fecha.
2. **Qué totales se comparan.** Recomendado: **recalcular los totales a mano para el día de la prueba**, partiendo de la tabla del plan (hoy = 2026-12-07) y anotando el cálculo en la evidencia. Alternativa: cambiar el reloj de Windows al 7 de diciembre de 2026 para reusar la tabla tal cual; es más rápido, pero mezcla la prueba con un reloj atrasado, que la app avisa y que además es uno de los casos a probar.
3. **Cómo se cargan los datos de ejemplo.** Recomendado: **restaurar un respaldo del conjunto ficticio** con su `.clave`, como dice el plan. Alternativa: cargarlos a mano; son decenas de cobros y la prueba dejaría de ser repetible.
4. **Orden del recorrido.** Recomendado: **primero el criterio 1 con datos escritos a mano** (app vacía, recién instalada), **después restaurar el conjunto ficticio** para los criterios 2, 3 y 4. Así se prueban las dos formas en que un coach empieza. Alternativa: restaurar primero; se perdería la prueba de la app vacía.
5. **Cuántas veces se repite.** Recomendado: **una vez completo, y solo los flujos afectados cuando se corrija una falla**, salvo que la corrección toque datos, migraciones o respaldo, donde se repite todo. Alternativa: repetir todo siempre; es más seguro y más caro en tiempo.

## Riesgos

- **El candidato envejece.** Cualquier cambio de código después del recorrido obliga a repetirlo. Por eso T-52 se hace cuando la tanda de correcciones está integrada y no antes.
- **Sin computadora limpia, el recorrido no prueba lo que T-49 dejó pendiente.** La máquina de Gabriel tiene Node, el repo y las dependencias. Queda escrito como límite, igual que en T-49.
- **Provocar «disco lleno» puede dañar algo del sistema** si se llena el disco principal. Se hace en una USB o en un disco virtual pequeño, nunca en `C:`.
- **Cambiar la fecha de Windows afecta a otros programas** y puede dejar copias con fechas futuras, que la app no poda (límite conocido de T-38). Se anota qué fechas se usaron y se limpia al terminar.
- **Un recorrido largo se interrumpe y se retoma otro día**, y los cobros cambian con la fecha. Cada bloque de totales se hace dentro del mismo día.

## Preguntas para Gabriel

1. ¿Aprobás las 5 decisiones recomendadas, en especial la 1 (correrlo en tu computadora, con los datos apartados, y heredar la advertencia de T-49)?
2. ¿Qué tareas de la tanda entran en el candidato que se va a probar: T-59, T-62, T-63 y T-64 solamente, o también T-58 y T-66?
3. ¿Conseguiste una computadora con Windows para T-51? Si aparece antes, conviene correr T-51 y T-52 el mismo día y ahorrar una instalación.
