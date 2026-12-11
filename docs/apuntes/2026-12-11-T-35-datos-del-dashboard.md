# Apunte — T-35: los datos del dashboard

## 1. Qué se construyó

La app ya sabe responder cuánto entró este mes, cuánto falta cobrar y cuánto está vencido.
También cuántos contactos nuevos hay y cuántos seguimientos están atrasados.
Todavía no hay pantalla; eso es T-36.

## 2. El flujo

1. La interfaz llama `window.api.getDashboard()`.
2. El proceso principal lee «hoy» y de ahí saca el mes.
3. Dentro de una transacción lee todos los cobros una vez y los contactos.
4. Reparte los cobros en ingresos, por cobrar y vencido.
5. Devuelve los cinco datos juntos, o solo un error.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/main/dashboard/handler.ts` | Calcula los datos |
| `src/shared/dashboard.ts` | Forma de la respuesta |
| `src/main/charges/list.ts` | La lectura de cobros ahora es una función que usan la lista y el dashboard |
| `src/shared/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts` | Canal `dashboard:get` |
| `src/main/dev/fictitious-data.ts` | Un lead creado hoy y un pago de hoy |
| `tests/dashboard.test.ts`, `tests/fictitious-data.test.ts` | Pruebas |

## 4. Conceptos nuevos

- **Transacción de lectura:** varias consultas ven la base como estaba en la primera, aunque otro programa guarde algo en medio. Es como sacar una foto y hacer todas las cuentas sobre ella.
- **WAL y lectores:** en el modo WAL, quien escribe anota los cambios en un archivo aparte, así que no detiene a quien lee. El lector ve lo último confirmado.
- **Prueba por mutación:** romper el código a propósito (quitar la transacción) y ver que una prueba falla. Si ninguna falla, la prueba no protege nada.

## 5. Por qué se hizo así

- Los montos salen de la misma función que la lista de cobros. Con consultas `SUM` propias habría dos definiciones de «vencido» que podrían separarse.
- Un solo canal: o llegan los cinco datos o ninguno.
- El mes se compara como texto (`2026-12`), porque las fechas se guardan como `AAAA-MM-DD`.

## 6. Qué podría romperse

- Si se agrega un estado de cobro, hay que decidir en qué monto entra.
- La lectura trae todos los cobros; con decenas de miles convendría sumar en SQL.
- Los totales del conjunto ficticio coinciden con la app real solo en parte de diciembre de 2026.

## 7. Autoevaluación

1. ¿Por qué las lecturas van dentro de una transacción?
2. ¿Por qué un reingreso no cuenta como lead nuevo?
3. ¿Qué devuelve el canal si falla la última de las consultas?

**Respuestas**

1. Para que los cinco datos salgan del mismo momento de la base.
2. Porque se cuenta la fecha de creación del contacto y el reingreso no crea uno nuevo.
3. Solo `dashboard-load-failed`, sin ningún dato.
