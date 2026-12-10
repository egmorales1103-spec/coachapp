# Apunte — T-34: conjunto ficticio ampliado

## 1. Qué se construyó

`npm run dev:ficticio` ahora carga datos con cobros pendientes, vencidos, pagados y anulados.
Hay una membresía cerrada que todavía debe, un ex cliente y un contacto sin teléfono.
Los totales se calcularon a mano para poder compararlos con lo que muestra la app.

## 2. El flujo

1. El script borra `datos-ficticios.db` y la crea de nuevo.
2. La carga se hace como si fuera tres meses antes de hoy.
3. Crea planes, contactos y membresías, registra pagos, anula y cierra con los mismos canales que usa la app.
4. Anota esa fecha antigua como la última apertura.
5. Al arrancar, la app genera los cobros de los meses que «no se abrió».

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/main/dev/fictitious-data.ts` | Arma el conjunto |
| `tests/fictitious-data.test.ts` | Compara cantidades y totales por estado con los calculados a mano |
| `tests/charge-generation.test.ts` | Una fecha ajustada a la nueva fecha de carga |

## 4. Conceptos nuevos

- **Inyectar la fecha:** las funciones no leen el reloj; reciben una función `today`. Pasando una fecha vieja, la carga cree que está en el pasado sin tocar el reloj de la computadora.
- **Cargar con los canales de la app:** en vez de insertar filas con SQL, los datos pasan por las mismas validaciones que los de un coach. Así no pueden quedar estados que la app no permite.
- **Total calculado a mano:** el valor esperado se obtiene aparte del código. Si saliera de la misma suma que se prueba, la prueba nunca fallaría.

## 5. Por qué se hizo así

Las fechas son relativas a hoy para que siempre haya cobros recientes. Las pruebas fijan «hoy» en 2026-12-07 para que los números no cambien. Toda la carga va en una transacción: si algo falla, no queda medio conjunto.

## 6. Qué podría romperse

- Una membresía empieza en una fecha fija (31 de enero de 2026) y suma un cobro cada mes. La tabla de totales coincide con la app real solo del 1 al 23 de diciembre de 2026.
- Si cambia una regla de generación o de cierre, la carga puede fallar o los totales dejar de coincidir.

## 7. Autoevaluación

1. ¿Por qué la carga usa una fecha de tres meses atrás?
2. ¿Por qué no insertar los datos con SQL?
3. ¿Por qué las pruebas fijan «hoy»?

**Respuestas**

1. Para que al abrir existan meses sin generar y aparezcan cobros pendientes y vencidos.
2. Porque se saltarían las validaciones y podrían quedar datos imposibles.
3. Porque los totales dependen de la fecha; sin fijarla, la prueba fallaría al pasar el tiempo.
