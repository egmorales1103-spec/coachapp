# Ficha de tarea — T-24: generar al abrir los cobros que falten

Estado: **aprobada (8 dic 2026): decisiones como se recomendaron** · CRM: CD-T-24 en `docs/plan_crm.json` · Entrega 2 · Tamaño M · Verificador independiente: **sí** · Revisión humana: **sí** (cobros y dinero) · Aprobación previa: no (no hay migración ni dependencia nueva)

## Objetivo

Cada vez que se abre la app, crear **los cobros que falten** de todas las membresías activas, desde el último cobro hasta hoy (D2, D4, D5), incluidos los meses en que la app no se abrió. Todo en **una transacción**, **sin duplicar** (abrir dos veces el mismo día no cambia la cantidad de cobros, criterio de éxito 2) y con el control del reloj de D20: si la fecha de la computadora es anterior a la última apertura, **no se genera nada** y queda el aviso. Una membresía con datos incompletos se **omite** sin frenar a las demás (flujo «Generar cobros» de la ficha de arranque). Esta tarea vive solo en el proceso principal: el aviso visible en pantalla llega con T-25.

## Depende de

- T-19 (conversión) y T-23 (migración 4, con `app_state.last_seen_on`) integradas. D20 y D26 aprobadas.
- Antes de programar, Gabriel aprueba las decisiones de abajo.
- Le siguen T-25 (al cambiar el día, y el aviso en pantalla), T-28, T-29, T-30, T-34 y T-44.
- Puede ir **en paralelo con T-26**: no comparten módulo ni migración; solo las dos tocan `src/main/index.ts`, en lugares distintos.

## Punto de entrada

- `generateCharges` y `DAYS_BEFORE_DUE` en `src/shared/rules/billing.ts` (T-16): ya calculan los periodos faltantes y el reloj retrocedido. **No se reescribe la regla**: se le pasan los periodos existentes y `lastSeenOn`.
- `validateMembership` en `src/shared/rules/membership.ts`: define qué es una membresía «incompleta» (D26).
- `readToday` y `insertCharge` del módulo `src/main/memberships/`: reutilizar o mover a un lugar común, sin duplicar.
- Módulo nuevo `src/main/charge-generation/` (decisión 1): `generate.ts` y `repository.ts`.
- `src/main/index.ts`: llamar a la generación después de abrir la base (y de cargar el conjunto ficticio) y **antes** de crear la ventana.
- Pruebas: `tests/charge-generation.test.ts`, en memoria salvo las de archivo bloqueado o disco lleno, que van con `openOnDisk()` (regla de T-61).

## Alcance

Entra:
- Función `generateMissingCharges(db, today)` que, en **una sola transacción `immediate`**:
  1. Lee `app_state.last_seen_on` y lo valida con `parseIsoDate`; valida «hoy» con `parseIsoDate` (apuntes de T-16).
  2. Si hoy es anterior a `last_seen_on`: no crea nada, no toca `last_seen_on` y devuelve el aviso de D20.
  3. Lee las membresías **activas** (`closed_on IS NULL`) con sus periodos ya cobrados, **incluidos los anulados** (D27: un anulado ocupa su periodo).
  4. Para cada una, arma los términos con `validateMembership` (inicio, día, precio y moneda guardados). Si no son válidos, la omite y anota el motivo.
  5. Inserta los cobros que da `generateCharges`, con `created_on` = hoy, con `INSERT` simple (nunca `INSERT OR REPLACE`, apunte de T-17).
  6. Pone `last_seen_on` = hoy.
- Un **informe** que devuelve la función (decisión 3): fecha, resultado (`generated`, `clock-behind` o `failed`), cobros creados por membresía y membresías omitidas con su motivo. Se guarda en memoria en el proceso principal para que T-25 lo muestre.
- Si algo falla, se deshace todo y la app abre igual (decisión 2); se reintenta en la próxima apertura.

No entra:
- Generar al cambiar el día con la app abierta, el canal del informe y el aviso en pantalla (T-25).
- Membresías cerradas: sus cobros hasta el cierre los genera T-29 al cerrar.
- Editar el día de la membresía (T-30) ni pantallas de cobros (T-28).
- Corregir un `last_seen_on` adelantado por un reloj que estuvo adelantado (decisión 5).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen.
- Ningún dato personal (nombre, teléfono, monto) en mensajes de error técnicos ni en logs.

Caso normal
- Una membresía con inicio hace 3 meses y la app sin abrir desde entonces: al abrir se crean los cobros que faltan, cada uno con su periodo, fecha límite (día 31 en febrero → 28 o 29) y el precio **de la membresía**, no el del plan (D7).
- Abrir dos veces el mismo día: la segunda no crea ningún cobro (criterio de éxito 2). Lo mismo al abrir al día siguiente si no toca ningún periodo nuevo.
- El cobro de un periodo se crea exactamente 7 días antes de su fecha límite, no 8 (D4).
- Un cobro **anulado** o **pagado** de un periodo impide crear otro de ese periodo.
- Una membresía **cerrada** no recibe cobros nuevos; una con inicio futuro recibe el primero solo cuando faltan 7 días.
- Después de generar, `last_seen_on` es hoy, también cuando no se creó ningún cobro.
- Primera apertura después de la migración 4 (`last_seen_on` vacío): se genera normalmente.
- Con el conjunto ficticio (`npm run dev:ficticio`), la carga y la generación conviven: la generación no crea cobros que la conversión ya creó.

Dato inválido o faltante
- Una membresía incompleta (por ejemplo, inicio fuera de 2000–2100 o día fuera de 1–31, armada a mano en la prueba): se omite, aparece en el informe con su motivo y **las demás sí se generan**.
- `last_seen_on` con un valor que no pasa `parseIsoDate`: no se genera nada y el informe dice `failed` con un motivo claro (no se toma como vacío).
- Reloj retrocedido (hoy < `last_seen_on`): ningún cobro creado, `last_seen_on` sin cambios y el informe con el aviso de D20.
- «Hoy» ilegible: no se genera nada y el informe lo dice.

Servicio externo caído
- Archivo bloqueado por otro programa o disco lleno durante la generación: no queda ningún cobro a medias ni `last_seen_on` cambiado; la app abre igual con el informe `failed`; al reabrir sin el problema, se generan todos.
- Falla simulada después de insertar algunos cobros: la transacción se deshace entera.
- Si alguna vez se intentara un cobro repetido (error de código), la restricción única de la base lo rechaza y se deshace todo, en vez de guardar un cobro doble.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio, con «hoy» inyectado (como `today: () => string` en los handlers de T-19).
- Verificador independiente: recibe solo la ficha. Intenta duplicar cobros (abrir varias veces, mismo día, días seguidos, después de anular uno), romper la transacción a la mitad, retroceder el reloj, colar una membresía incompleta y que un periodo anulado vuelva a generarse.
- Prueba manual: con la base de desarrollo, ver que al abrir dos veces la cantidad de cobros del detalle de un cliente no cambia; cambiar la fecha de Windows hacia atrás y comprobar que no se crea nada.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas sin contar pruebas, rama `feat/generar-cobros-al-abrir`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte con los conceptos nuevos (transacción `immediate` sobre varias membresías, idempotencia por restricción única, por qué no se mueve `last_seen_on` hacia atrás).

## Decisiones de diseño (aprobadas por Gabriel el 8 dic 2026, tal como se recomendaron)

1. **Dónde vive.** Recomendado: módulo nuevo `src/main/charge-generation/`, separado de `src/main/charges/` (donde T-26 y T-27 ponen pagar y anular). Así T-24 y T-26 pueden ir en paralelo sin tocar los mismos archivos. Alternativa: todo en `src/main/charges/`, pero entonces las dos tareas chocan en `repository.ts`.
2. **Si la generación falla al abrir.** Recomendado: **la app abre igual**, sin cobros nuevos y con el informe `failed`; se reintenta en la próxima apertura (y, con T-25, en el próximo chequeo). El coach puede seguir trabajando con contactos y pagos. Alternativa: frenar el arranque con un mensaje, como cuando falla la migración; es más seguro pero deja al coach sin app por un archivo bloqueado un rato.
3. **Cómo se avisa en T-24.** Recomendado: T-24 **solo devuelve y guarda el informe** en el proceso principal; el canal y el aviso en pantalla los agrega T-25, que el plan ya describe como «avisar qué membresías se omitieron». Así T-24 no toca `ipc.ts`, `preload` ni la interfaz. Alternativa: un `dialog` de Electron al abrir; es más código que se tira cuando llegue T-25.
4. **Una transacción para todas las membresías.** Recomendado: **una sola**, como dice el plan: o se genera todo lo de ese día, o nada, y `last_seen_on` avanza junto con los cobros. Las omitidas no la rompen porque se filtran antes de insertar. Alternativa: una por membresía; deja estados intermedios difíciles de razonar.
5. **Reloj que estuvo adelantado.** D20 dice que un reloj adelantado no se puede detectar. Si la computadora tuvo un día la fecha en 2030 y se abrió la app, `last_seen_on` queda en 2030 y desde entonces cada apertura avisa «reloj retrocedido» y no genera. Recomendado: **aceptarlo en T-24** como riesgo conocido; el aviso de T-25 muestra la fecha de la última apertura para que se entienda. Si se quiere una salida («la fecha correcta es hoy, seguir»), es una tarea nueva con su propia regla. No se agrega una tarea para eso por ahora (aprobado el 8 dic 2026).
6. **Modo de datos ficticios.** Recomendado: la generación **corre también** con `dev:ficticio`, después de la carga. Es justo el lugar para ver el flujo con datos de prueba.
7. **Falla al leer «hoy»** (hallazgo del verificador, aprobado el 8 dic 2026). Una excepción al leer la fecha también termina en un informe `failed`; la app abre igual, como dice la decisión 2.

## Riesgos

- Cobros dobles: los frena la restricción única de T-17 y el uso de `INSERT` simple; el verificador lo intenta por varios caminos.
- Un anulado que se vuelve a generar: se pasan **todos** los periodos de la membresía, no solo los pendientes.
- «Hoy» en UTC en vez de local: se usa `localToday` de `src/main/clock.ts`, nunca `toISOString()` (apunte de T-16).
- Muchos meses sin abrir: son pocas filas (12 por año por membresía) en la misma transacción.
