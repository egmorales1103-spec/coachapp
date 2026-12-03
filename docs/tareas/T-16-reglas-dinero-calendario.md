# Ficha de tarea — T-16: reglas puras de dinero y calendario

Estado: **integrada (#5, 30 nov 2026); preguntas abiertas decididas el 3 dic 2026** · Entrega 1 · Tamaño M (una sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (dinero y reglas de cobro)

## Objetivo

Funciones puras de TypeScript que deciden todo lo que el dinero y el calendario necesitan: validar precios y membresías, calcular la fecha límite de cada mes, saber qué cobros faltan por generar y en qué estado está un cobro. **Sin base de datos, sin Electron y sin leer el reloj:** «hoy» entra siempre como parámetro (D20).

## Depende de

- T-02 cumplida. Reglas ya aprobadas: D3, D4, D5, D11, D12, D20, D25, D26, D27.
- La tarea no incluye migraciones, dependencias nuevas, borrados ni cambios de reglas de negocio.
- La usan después T-17, T-19, T-24, T-28, T-30, T-32 y T-35.

## Punto de entrada

- `src/shared/rules/index.ts`: API pública. Importar siempre desde ahí.
- Pruebas: `tests/rules.test.ts`.

## Alcance

Entra:
- Dinero en céntimos enteros con moneda; rechaza cero, negativos, decimales y moneda faltante (`money.ts`).
- Fechas como texto `AAAA-MM-DD` y periodos `AAAA-MM` (`date.ts`).
- Fecha límite por periodo, con el día 29, 30 y 31 ajustados a meses cortos y febrero bisiesto (`billing.ts`).
- Cobros que faltan por generar, con la regla de los 7 días y sin duplicar; detección de reloj retrocedido (`billing.ts`).
- Vista previa de cuántos cobros crea una membresía (D25).
- Estado del cobro calculado: pendiente, vencido, pagado, anulado (`billing.ts`).
- Membresía incompleta si su fecha o su precio no son válidos (`membership.ts`).

No entra:
- Tablas, consultas o transacciones (T-17, T-24). Estas funciones reciben los periodos que ya existen y devuelven lo que falta; guardar es de otra tarea.
- Cierre de membresía (D28, T-29) y fecha de pago futura (D27, T-26): necesitan datos que aún no existen.
- Mostrar montos en pantalla (formato de colones).

## Decisiones de diseño

1. **Fechas como texto, no `Date`.** Un `Date` lleva hora y zona; un día calendario no. Con texto no hay un «mañana» por zona horaria. Un tipo con marca (`IsoDate`) evita mezclar un texto cualquiera con una fecha ya validada.
2. **Dónde viven:** `src/shared/rules/`. La pantalla necesita la vista previa de D25 antes de confirmar, y `shared` lo usan el proceso principal y la interfaz. Son puras, así que no rompen la regla de que la interfaz no toca base ni disco. Alternativa descartada: `src/main/rules/` obligaría a un canal IPC solo para contar cobros.
3. **Errores como valores (`Result`), no excepciones.** Un precio con decimales o una fecha mal escrita son casos esperados, no fallos del programa. El tipo obliga a quien llama a manejarlos y permite devolver varios problemas juntos (membresía incompleta). Las excepciones quedan para errores de programación.
4. **Entradas `unknown` en validadores**, porque llegan de la interfaz y no son de fiar (CLAUDE.md, seguridad).
5. **Fechas válidas de 2000 a 2100.** Evita un detalle de `Date.UTC` con años menores a 100 y un cuelgue real hallado por el verificador: con año 9999 el recorrido de periodos no terminaba.

## Criterios de aceptación

Caso normal
- Día 31 en meses de 30, 28 y 29 días da el último día del mes; marzo vuelve al 31.
- Inicio el 29, 30 y 31 genera la secuencia correcta, incluido febrero.
- Varios meses sin abrir generan todos los cobros que faltan.
- Inicio hoy genera 1 cobro; inicio futuro a más de 7 días, 0; dentro de 7 días, 1.
- Abrir dos veces el mismo día no crea cobros nuevos; un periodo anulado no se regenera.
- Vencido solo desde el día siguiente a la fecha límite.

Dato inválido o faltante
- Precio 0, negativo, decimal, texto o no finito: rechazado. Moneda faltante o mal escrita: rechazada.
- Fecha inexistente o mal escrita (30 de febrero, `2027-1-1`): rechazada.
- Membresía incompleta: devuelve todos los problemas, no solo el primero.

Servicio externo caído
- No hay servicios externos: las reglas no leen reloj, zona horaria ni disco. Se prueba que el resultado es igual con zonas horarias opuestas.
- Reloj retrocedido: no genera cobros y devuelve un aviso (D20).

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Verificador independiente: otra sesión recibe solo esta ficha y la lista de archivos, busca fechas que rompan el cálculo y compara contra un cálculo a mano.

## Preguntas abiertas (decididas por Gabriel el 3 dic 2026; ver «Decisiones»)

1. **Primer periodo con el día de la membresía editado.** D5 dice que el primer cobro vence el día de inicio; D26 dice que editar el día solo afecta periodos sin cobro. Si el primer periodo aún no tiene cobro y el coach edita el día, ¿vence el 1.º mes el día de inicio o el día editado? Hoy: **siempre el día de inicio** en el primer periodo.
2. **Moneda permitida.** Hoy acepta cualquier código de 3 letras mayúsculas. ¿Solo CRC y USD?
3. **Un cobro con fecha de pago y anulado a la vez.** D27 lo prohíbe; hoy `chargeStatus` lo trata como dato inconsistente (error), no decide cuál gana.
4. **Cierre de membresía (D28).** No hay parámetro de fecha de cierre; se agrega en T-29.
5. **Periodos anteriores al inicio tras editar el día.** Si el día editado cae antes de la fecha de inicio en el primer mes, no se crea nada extra; confirmar que es lo esperado.

## Riesgos

- Que T-17/T-24 pasen `existingPeriods` sin incluir los anulados: se regenerarían (D27). La regla vive en esta ficha y en la prueba «un periodo anulado ocupa su lugar»; el código ya no lleva comentarios.
- Que alguien use `new Date()` en lugar de pasar «hoy»: rompería la prueba de repetibilidad.

## Decisiones (3 dic 2026)

1. **Primer mes con el día editado: opción A.** El primer mes siempre vence el día de inicio, aunque el día de la membresía se edite antes de que exista ese cobro. El día editado vale desde el segundo mes. Si el coach quiere otra fecha para el primer cobro, cambia la fecha de inicio. Se agrega a D26 en `ficha_arranque.md`.
2. **Moneda: opción B, solo CRC.** `parseMoney` rechaza cualquier otra moneda con `currency-invalid`. Cada monto sigue guardando su moneda (D12), así que sumar otra después es cambiar `ACCEPTED_CURRENCIES` y su regla, sin migración. Evita que el dashboard (T-35) sume monedas distintas.
3. **Pagado y anulado a la vez: opción A.** `chargeStatus` lo sigue tratando como dato inconsistente (error). Además, T-23 agrega una restricción en la base para que ese estado no pueda guardarse.
4. **Cierre de membresía:** sin cambio, queda en T-29.
5. **Día editado antes del inicio en el primer mes: opción A.** No se crea un cobro extra para ese mes; un periodo tiene un solo cobro (D26).

Cambio de código: `money.ts` (solo CRC), pruebas nuevas para las decisiones 1, 2 y 5, y se quitan los comentarios de los archivos de T-16 por la regla del 30 nov.

## Entrega

- Rama `feat/reglas-dinero-calendario`, PR en borrador contra `main`.
- Apunte: `docs/apuntes/2026-11-26-T-16-reglas-dinero-calendario.md`.
- Antes del merge, Gabriel le explica el cambio a Claude.

## Resultado del verificador independiente

Recibió solo esta ficha y la lista de archivos de `src/shared/rules/`. De 31 casos a mano, 29 coincidieron. Hallazgos y corrección:

1. **Media:** con «hoy» en el año 9999, `generateCharges` no terminaba (memoria agotada). Corregido: `parseIsoDate` solo acepta 2000–2100.
2. **Baja:** `chargeStatus` con `paidOn` ausente (`undefined`) daba «pagado». Corregido: cualquier valor vacío cuenta como sin pago.
3. **Baja:** `validateMembership(null)` lanzaba `TypeError`. Corregido: devuelve membresía incompleta.

Las tres tienen prueba en `tests/rules.test.ts`.
