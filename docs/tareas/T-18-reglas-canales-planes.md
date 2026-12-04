# Ficha de tarea — T-18: reglas y canales de planes

Estado: **aprobada (4 dic 2026): decisiones 1 a 8 como se propusieron; hallazgos del verificador resueltos el mismo día (decisiones 9 a 13)** · CRM: CD-T-18 en `docs/plan_crm.json` · Entrega 1 · Tamaño S (media sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (regla de negocio y dinero)

## Objetivo

Que el coach pueda **crear, editar, listar, desactivar y reactivar** sus planes (nombre y precio mensual), con las reglas de D24: nombre y precio mayor que cero; un plan usado no se borra, se desactiva; sin descuentos. Solo reglas y canales; la pantalla es T-20.

## Depende de

- T-17 integrada (tabla `plans`, PR #38).
- D24 aprobada; D7 (la membresía conserva su precio).
- Contrato de canales y errores de T-08, igual que contactos (T-11).
- Le sigue T-19 (convertir a cliente, que elige un plan activo) y T-20 (pantalla de planes).

## Punto de entrada

- Regla pura en `src/shared/rules/plan.ts` (ya tiene `PLAN_NAME_MAX_LENGTH`): `validatePlanInput` y `planNameKey`.
- Tipo `Plan` en `src/shared/plan.ts`, como `src/shared/contact.ts`.
- Consultas en `src/main/plans/repository.ts` y manejadores en `src/main/plans/handlers.ts`, con el mismo estilo que `src/main/contacts/`.
- Canales en `src/shared/ipc.ts` → `src/main/index.ts` → `src/preload/index.ts`.
- Pruebas: `tests/rules-plan.test.ts` y `tests/plans-handlers.test.ts`.

## Alcance

Entra:
- `plans:create` — nombre y precio (`amountCents`, `currency`). Guarda con `created_on` = hoy (D20).
- `plans:update` — cambia nombre y precio de un plan, activo o desactivado. **No toca las membresías** (D7: conservan su precio).
- `plans:list` — todos los planes, activos primero y después por nombre; cada uno con `deactivated_on`.
- `plans:deactivate` y `plans:reactivate` — ponen o quitan `deactivated_on`.
- Nombre: se recortan los blancos de los extremos con `trimBorderBlanks` (T-11), se rechazan vacío, caracteres de control y más de 60 caracteres, con un largo máximo de entrada antes de revisarlo.
- Precio: `parseMoney` (T-16): entero, mayor que cero, CRC, hasta `MAX_AMOUNT_CENTS`.
- Nombre repetido (decisión 3): se compara una clave normalizada en el proceso principal, dentro de la transacción, porque la base solo ignora mayúsculas en letras sin tilde (T-17, decisión 10).
- Corregir el mensaje de `validateMembership` que dice «entre 1 y 31» a mano: usa `MEMBERSHIP_DAY_MAX` (hallazgo del verificador de T-17).

No entra:
- Pantalla de planes (T-20) y elegir plan al convertir (T-19).
- Borrar planes (decisión 1).
- Descuentos o precio distinto al convertir (D24).
- Otras monedas (T-16: solo CRC).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen.

Caso normal
- Crear «Mensual» a 2 500 000 céntimos CRC: queda activo, con `created_on` de hoy.
- Editar el precio de un plan con membresías: el plan cambia y el `price_cents` de cada membresía sigue igual (D7).
- Desactivar un plan lo deja con `deactivated_on` de hoy; reactivarlo lo deja vacío. La lista muestra los activos primero.
- `'  Mensual  '` se guarda como `'Mensual'`.

Dato inválido o faltante
- Nombre vacío, solo blancos o invisibles, con caracteres de control, de 61 caracteres o no texto: error claro, no se guarda.
- Precio 0, negativo, con decimales, como texto (`'1500'`, `'1e3'`), mayor que el tope, o moneda distinta de CRC: error, no se guarda.
- Nombre repetido según la decisión 3 («mensual», «MENSUAL», «Básico» contra «BÁSICO» y contra «Basico»), contra un plan activo o desactivado: `duplicate-plan-name`, no se guarda. Al editar, el propio plan no cuenta como repetido.
- Editar, desactivar o reactivar un `id` que no existe o no es un entero positivo: «plan no encontrado» o «identificador no válido».

Servicio externo caído
- Base de solo lectura o disco lleno al crear, editar, desactivar o reactivar: `ok: false` con mensaje claro y el plan queda como estaba.
- Se repite: desactivar un plan ya desactivado o reactivar uno activo no cambia nada y devuelve el plan (no cambia la fecha de desactivación original).

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio, con tabla de nombres repetidos.
- Verificador independiente: recibe solo la ficha. Intenta colar nombres repetidos con tildes, mayúsculas, espacios internos y Unicode raro, montos fuera de rango y cambiar el precio de una membresía editando el plan.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas, rama `feat/planes-reglas-canales`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte si hay conceptos nuevos (clave normalizada, normalización Unicode).

## Decisiones de diseño (aprobadas por Gabriel el 4 dic 2026, tal como se recomendaron)

1. **Borrar planes.** D24 dice que un plan *usado* se desactiva. ¿Y uno sin usar? Recomendado: **no se borra ningún plan** en el MVP; cualquiera se desactiva. Una sola regla, sin borrados (CLAUDE.md pide aprobación para borrar datos) y sin diferencia entre «usado» y «sin usar».
2. **Reactivar.** Recomendado: **sí**. En T-17 quedó que un plan desactivado conserva su nombre; reactivarlo es la forma de volver a usarlo.
3. **Qué cuenta como nombre repetido.** Recomendado: comparar una clave que **ignora mayúsculas, tildes y espacios repetidos** (normalización Unicode NFD sin marcas, minúsculas en español y espacios internos reducidos a uno). «Básico», «BÁSICO», «Basico» y «Básico  » chocan. Costo: «Niño» y «Nino» también chocan; para nombres de planes no es un problema real. Es un **error**, no un aviso con confirmación como el teléfono, porque el nombre del plan es único (T-17, decisión 1).
4. **Renombrar un plan con membresías.** Recomendado: **se permite**. Las membresías guardan su propio precio (D7), pero muestran el nombre del plan; renombrar «Mensual» a «Mensual 2027» lo verán también las membresías viejas. Alternativa: bloquear el cambio de nombre si el plan tiene membresías.
5. **Editar un plan desactivado.** Recomendado: **se permite** (nombre y precio), sin reactivarlo.
6. **Moneda en el canal.** Recomendado: el canal recibe `amountCents` y `currency`, y se valida con `parseMoney`, igual que la membresía. Sin moneda por omisión escondida. La pantalla (T-20) convierte colones a céntimos.
7. **Tope de precio de negocio.** Recomendado: **ninguno más allá de `MAX_AMOUNT_CENTS`** (T-17). Un tope como ₡10 000 000 al mes podría frenar un error de tipeo, pero es una regla nueva que D24 no pide.
8. **Lista.** Recomendado: un solo canal que devuelve todos los planes con `deactivated_on`; la pantalla de conversión (T-19/T-20) muestra solo los activos. No hace falta contar membresías por plan, porque no hay borrado (decisión 1).
9. **Nombre de solo marcas invisibles (hallazgo del verificador).** Si la clave normalizada del nombre queda vacía, se rechaza con `plan-name-empty`. Contactos tiene el mismo hueco (comparte `trimBorderBlanks`); no se toca aquí: queda como tarea aparte (T-59) que se agrega al plan al cerrar T-18.
10. **Clave más estricta (hallazgo del verificador).** La clave del nombre usa NFKD (letras de ancho completo y ligaduras pasan a su forma normal) y quita también los invisibles internos (`\p{Cf}`, guion blando, rellenos de Hangul y demás del conjunto de `trimBorderBlanks`). Las letras de otros alfabetos parecidas a las latinas (homoglifos) quedan fuera del MVP.
11. **NFC antes de guardar.** El nombre se normaliza a NFC después de recortarlo, para que el límite de 60 cuente letras visibles y no tildes sueltas.
12. **Repetir desactivar o reactivar sobre una base de solo lectura** devuelve `ok: true` con el plan intacto, porque no hay nada que escribir. Es lo que pide «se repite».
13. **Tamaño del PR.** Se acepta un solo PR de unas 750 líneas, con cerca del 60 % de pruebas, como en T-11 (decisión 6).
14. **Límites conocidos de la clave (segunda pasada del verificador, aceptados el 4 dic 2026).** No se cambia el código: (a) los rellenos que se ven como espacio (U+3164, U+2800, U+115F, U+1160, U+FFA0) se quitan, así que «PlanㅤBásico» no choca con «Plan Básico»; (b) un salto de línea Unicode interno (U+2028, U+2029) se acepta y cuenta como espacio; (c) NFKD hace chocar nombres que se ven distintos: «Nº 1» con «No 1», «Plan ²» con «Plan 2», «™» con «TM», «①» con «1». El coach escribe los nombres a mano; (a) y (b) solo pasan pegando caracteres a propósito, y (c) solo da un aviso de repetido.

## Riesgos

- Que la clave normalizada en el código y el `COLLATE NOCASE` de la base no coincidan: la base nunca rechaza algo que el código acepta, porque la clave del código es más estricta (todo lo que choca en `NOCASE` también choca en la clave). La prueba lo comprueba con «mensual»/«MENSUAL».
- Si la base rechaza el nombre por `UNIQUE` (por ejemplo, un plan creado por otro camino), el canal devuelve `duplicate-plan-name` y no el error genérico.
- Comparar todos los nombres en memoria es lineal en la cantidad de planes; un coach tiene pocos, así que no se agrega columna ni índice.
