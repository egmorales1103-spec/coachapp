# Lista de revisión humana — T-07: migración 1, contacto mínimo

Archivo a revisar: `src/main/db/migrations/001-contacts.ts` · PR #7 · Una vez integrada, la migración no se edita; si algo falla se corrige con la migración 2.

## 1. Decisiones aprobadas (¿el código las refleja?)

- [ ] Tabla `contacts` con exactamente 4 columnas: `id`, `name`, `stage`, `created_on`. Sin teléfono ni origen (son de T-10).
- [ ] Seis etapas en el CHECK de `stage`: `lead`, `contactado`, `negociando`, `cliente`, `ex_cliente`, `perdido`. Revisar la ortografía letra por letra: un error obliga a reconstruir la tabla.
- [ ] `stage` con `DEFAULT 'lead'` y `NOT NULL`.
- [ ] Largo máximo del nombre: 100.
- [ ] Sin `UNIQUE` en `name`: se permiten nombres repetidos.
- [ ] `created_on` sin `DEFAULT`: lo pasa quien inserta. No debe aparecer `CURRENT_DATE` (usa UTC).

## 2. Los CHECK, uno por uno

| Qué hace | Qué preguntarse |
|---|---|
| `typeof(name) = 'text'` | Solo detecta blobs. Un número JS se guarda como texto por la afinidad `TEXT`; la regla pura lo rechaza. ¿Se acepta esa brecha? |
| `instr(name, char(0)) = 0` | Rechaza el NUL embebido, que hace que `length()` se corte y evitaba el límite de 100. |
| `length(name) <= 100` | SQLite cuenta caracteres, no unidades UTF-16; coincide con `[...texto].length` de la regla. |
| `length(trim(name, char(...))) > 0` | Que el nombre no quede vacío tras recortar espacios e invisibles. |
| `created_on GLOB 'AAAA-MM-DD'` | Solo valida la forma. |
| `date(created_on) IS created_on` | Rechaza fechas imposibles. Debe ser `IS`, no `=`: `date()` devuelve `NULL` en fechas inválidas y un CHECK deja pasar `NULL`. |

## 3. La lista de caracteres (49 códigos fijos)

- [ ] Es una defensa en capas, no una garantía de que estén todos. La garantía real es que T-08 llame a `validateContactName` antes de insertar.
- [ ] Incluye los casos que nombra la ficha: 8203 (ancho cero), 160 (no separación), 12288 (ideográfico), 65279 (BOM).
- [ ] Es una foto fija. Ampliarla después exige la migración 2 con reconstrucción de tabla.

## 4. Lo que la migración no hace, a propósito

- [ ] Sin `STRICT` (no se comprobó la versión de SQLite de better-sqlite3; `typeof()` cubre lo esencial).
- [ ] Sin índices (todavía no hay consultas).
- [ ] Sin historial de etapas ni triggers (T-10 y T-13).

## 5. El corredor, fuera del archivo

- [ ] `version: 1` y `up: (db) => db.exec(CREATE_CONTACTS)`. El corredor de T-05 la envuelve en una transacción con `user_version`; si falla, se deshace todo.
- [ ] Una sola interpolación en la SQL, `${INVISIBLE_AND_SPACE_CODE_POINTS}`, que es una constante numérica del código, no entrada del usuario.
- [ ] `migrations/index.ts` solo agrega el import y `[createContacts]`.

## 6. Qué ya está probado

- Pruebas automáticas: 128 pasan, con casos de rechazo para cada CHECK.
- Verificador independiente: aprobado con observaciones; los dos huecos reales que encontró están cerrados (U+FFA0 en la regla; NUL embebido y fecha imposible en la base).
- Prueba manual (30 nov 2026): base nueva con `user_version = 1`, columnas correctas, 0 filas, sin copia previa.
- No probado: disco lleno (no se puede simular de forma portable en Windows; lo cubren la falla a mitad y el archivo bloqueado).

## 7. Brechas conocidas (cubiertas por la regla pura, no por la base)

- Invisibles raros fuera de la lista de SQL (U+034F, U+FE0F, entre otros).
- Un número JS como nombre queda guardado como texto.
- La lista de SQL y la clase de la regla se mantienen alineadas a mano.

## 8. Preguntas para decidir

1. ¿Sirve que un nombre solo con invisibles raros llegue a la base si alguien salta la regla? Hoy solo lo frena la regla pura.
2. ¿Se rechaza `created_on` fuera de un rango razonable de años? Hoy se acepta cualquier fecha real.
3. ¿Se deja el límite de 100 caracteres sin margen? Si un nombre real lo supera, se corrige con la migración 2.

## Decisión

- [ ] Aprobada tal cual
- [ ] Aprobada con cambios: ______________________
- [ ] Rechazada: ______________________

Revisó: Gabriel Morales · Fecha: ____________
