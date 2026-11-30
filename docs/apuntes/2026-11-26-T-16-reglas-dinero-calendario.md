# Apuntes — T-16: reglas puras de dinero y calendario

Fecha: 2026-11-26 · rama `feat/reglas-dinero-calendario` · Entrega 1 · ficha en [docs/tareas/T-16-reglas-dinero-calendario.md](../tareas/T-16-reglas-dinero-calendario.md)

## Orden de lectura (≈ 50 min)

| # | Archivo | Min | Para qué |
|---|---|---|---|
| 1 | `docs/tareas/T-16-reglas-dinero-calendario.md` | 8 | Qué se pidió, qué no, y las preguntas abiertas |
| 2 | `src/shared/rules/result.ts` | 3 | El tipo `Result`: cómo se devuelven los errores |
| 3 | `src/shared/rules/date.ts` | 10 | Fechas como texto y aritmética de calendario |
| 4 | `src/shared/rules/money.ts` | 4 | Céntimos y moneda |
| 5 | `src/shared/rules/membership.ts` | 5 | «Membresía incompleta» (D26) |
| 6 | `src/shared/rules/billing.ts` | 15 | Fecha límite, cobros que faltan, estado del cobro |
| 7 | `tests/rules.test.ts` | 5 | Cada prueba es una regla escrita como ejemplo |

## Rompelo vos: 3 experimentos

Corré `npm test` después de cada cambio y volvé a dejar el código como estaba.

1. **En `billing.ts` cambiá `DAYS_BEFORE_DUE` de 7 a 5.** Fallan «el cobro nace 7 días antes» y «inicio futuro». Aprendés que esa regla vive en una sola constante y que las pruebas la protegen.
2. **En `chargeStatus` cambiá `today > charge.dueDate` por `today >= charge.dueDate`.** Falla «pendiente hasta el día de la fecha límite». Es el error clásico de «un día de más»: D3 dice que vence al día siguiente.
3. **En `dueDateOf` quitá el `Math.min(...)` y poné solo `dayOfMonth`.** Fallan las pruebas del día 31 en abril y febrero; además `makeDate` produciría fechas que no existen, como `2027-02-31`. Ahí ves por qué el ajuste al último día es necesario.

## 1. Qué se construyó

- Funciones que deciden, sin tocar la base ni la pantalla, cuánto cuesta una membresía, cuándo vence cada mes y qué cobros faltan por crear.
- Reglas para validar precios, fechas y membresías, con mensajes en español.
- Un cálculo del estado de un cobro (pendiente, vencido, pagado, anulado) que nunca se guarda: siempre se deduce de las fechas.

## 2. El flujo, paso a paso

Acción principal: «hoy se abre la app y hay que crear los cobros que falten» (lo conectan T-24 y T-19 después).

1. Quien llama lee de la base la membresía, los periodos que ya tienen cobro (**incluidos los anulados**) y la última fecha en que la app corrió.
2. Pasa esos datos y «hoy» a `generateCharges`.
3. Si «hoy» es anterior a la última fecha vista, devuelve lista vacía y un aviso (D20) y termina.
4. Si no, empieza por el mes de inicio y recorre mes a mes.
5. Para cada mes calcula su fecha límite (`dueDateFor`): el primer mes es el día de inicio; los demás, el día de la membresía ajustado al último día del mes.
6. Si la fecha de nacimiento del cobro (límite − 7 días) es posterior a «hoy», para: los meses siguientes tampoco nacieron.
7. Si el mes no está entre los existentes, lo agrega a la lista de cobros nuevos.
8. Devuelve la lista. Quien llama la guarda en una transacción (T-24); esta tarea no guarda nada.

Abrir otra vez el mismo día: el paso 7 ve todos los meses ya existentes y devuelve vacío.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/shared/rules/result.ts` | Tipo `Result` (éxito o lista de errores) |
| `src/shared/rules/date.ts` | Valida `AAAA-MM-DD`, suma días, pasa al mes siguiente |
| `src/shared/rules/money.ts` | `parseMoney`: entero positivo + moneda de 3 letras |
| `src/shared/rules/membership.ts` | `validateMembership`: fecha, precio y día de la membresía |
| `src/shared/rules/billing.ts` | `dueDateOf`, `generateCharges`, `previewChargeCount`, `chargeStatus` |
| `src/shared/rules/index.ts` | Puerta de entrada única |
| `tests/rules.test.ts` | Pruebas de los casos normal, inválido y de «sin servicios» |
| `docs/tareas/T-16-…md` | Ficha con alcance y preguntas abiertas |

## 4. Conceptos nuevos

- **Función pura:** con los mismos datos de entrada devuelve siempre lo mismo y no toca nada fuera de sí misma (ni base, ni reloj, ni archivos). Por eso se prueba con ejemplos sin preparar nada.
- **Tipo con marca (`IsoDate`):** un `string` con una etiqueta que solo existe para TypeScript. Evita pasar un texto cualquiera donde se espera una fecha ya validada.
- **`Result`:** un valor que dice «salió bien, acá está» o «salió mal, acá están los motivos». Se comprueba con `if (r.ok)`.
- **Idempotencia:** hacer la misma operación dos veces deja el mismo resultado que hacerla una. Aquí se logra porque la función solo devuelve lo que **falta**.
- **Zona horaria:** un `Date` de JavaScript es un instante, no un día. El mismo instante es «hoy» en un país y «mañana» en otro. Las fechas de texto no sufren eso.
- **`Date.UTC(año, mes, 0)`:** el día 0 de un mes es el último del anterior; sirve para saber cuántos días tiene un mes, bisiestos incluidos. Se usa UTC porque no tiene cambios de horario.

## 5. Decisiones no obvias

| Decisión | Alternativa descartada | Por qué |
|---|---|---|
| Fechas como texto `AAAA-MM-DD` | `Date` | Sin zona horaria no hay desfases; el texto ISO se ordena igual que el calendario, así `a < b` basta |
| Código en `src/shared/rules/` | `src/main/rules/` | La interfaz necesita la vista previa de D25 sin ir al proceso principal; son puras y no tocan disco |
| Errores como valores (`Result`) | Excepciones | Un precio mal escrito es normal, no un fallo; el tipo obliga a manejarlo y permite varios errores juntos |
| La función **devuelve** los cobros faltantes | Que inserte en la base | Probarla no exige base; la idempotencia sale de recibir los periodos existentes |
| `existingPeriods` incluye anulados | Solo los activos | D27: un anulado ocupa su periodo; si no, reaparecería un cobro anulado |
| Primer mes vence el día de inicio siempre | Usar el día editado | D5 lo dice; el caso de edición quedó como pregunta abierta |
| Moneda: 3 letras mayúsculas | Lista cerrada | No hay regla escrita que limite monedas; no la invento |
| Estado inconsistente (pagado y anulado) es error | Elegir uno | D27 lo prohíbe; mejor avisar que ocultar un dato corrupto |

## 6. Qué podría romperse

- Que quien use `generateCharges` olvide los periodos anulados: reaparecerían cobros.
- Que alguien guarde el estado «vencido» en la base: quedaría desactualizado al día siguiente.
- Que se pase `new Date().toISOString().slice(0, 10)` como «hoy»: eso es la fecha en UTC, no la de Windows, y de noche en Costa Rica da el día siguiente. T-24 debe armar «hoy» con la fecha **local**.
- Un reloj **adelantado** no se detecta (D20): generaría cobros antes de tiempo y `lastSeenOn` quedaría en el futuro, bloqueando la generación hasta que pase esa fecha.
- Años fuera de 2000–2100 se rechazan: es un límite elegido, no de la regla de negocio. Existe porque el verificador halló que con año 9999 el recorrido de periodos no terminaba (memoria agotada). Si el producto vive más allá de 2100, hay que subirlo.

## 7. Tres preguntas de autoevaluación

1. ¿Por qué `generateCharges` recibe `today` en lugar de llamar a `new Date()`?
2. Una membresía inicia el 31 de enero con el día 31. ¿Qué fecha límite tienen febrero de 2027, febrero de 2028 y abril? ¿Y por qué marzo vuelve al 31?
3. Un cobro vence el 10 de marzo y nadie lo pagó. ¿Qué estado tiene el 10? ¿Y el 11? ¿Dónde se guarda ese estado?

**Respuestas**

1. Para que la función sea pura: se puede probar con cualquier fecha, abrir dos veces el mismo día da lo mismo y no depende de la zona horaria ni del reloj de la máquina (D20).
2. 28 de febrero de 2027, 29 de febrero de 2028 (bisiesto) y 30 de abril. Marzo vuelve al 31 porque el día de la membresía sigue siendo 31; el ajuste se hace por mes y no cambia el día guardado.
3. Pendiente el 10 y vencido el 11 (vence al día siguiente). No se guarda: se calcula con `chargeStatus` cada vez a partir de la fecha límite, la fecha de pago y «hoy».
