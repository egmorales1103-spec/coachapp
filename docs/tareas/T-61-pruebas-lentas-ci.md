# Ficha de tarea — T-61: pruebas lentas en CI

Estado: **aprobada (7 dic 2026): decisiones 1 a 5 como se propusieron** · CRM: CD-T-61 en `docs/plan_crm.json` · Entrega 1 · Tamaño S · Verificador independiente: **no** en el plan; **sí** por pedido de Gabriel (todas las tareas pasan por verificador) · Revisión humana: no (solo pruebas y CI)

## Objetivo

Que el CI deje de fallar por pruebas que se pasan del límite de 5 s en el Windows de GitHub sin que el cambio tenga la culpa. Pasó en el PR #47 (migración 3) y en el PR #50 (una prueba trivial de seguimientos que tardó 5,97 s). El plan ya amplió el alcance: T-61 cubre **todas** las pruebas, no solo las de la migración 3 (registro de cambios del 7 dic 2026).

## Diagnóstico (CI de `main` del 7 dic 2026, después de T-23)

- `npm test` tarda **135 s** en CI. En local tarda unos 7 s. Crece con cada tarea: el PR #50 tardó 93 s.
- Ocho archivos crean **una base en disco por prueba** (`mkdtempSync` en `tmpdir()` + `openDatabase`, que corre todas las migraciones y pone WAL):

| Archivo | Pruebas | Tiempo en CI | Pruebas que usan el disco de verdad¹ |
|---|---|---|---|
| `migration-002-contact-details` | 42 | 16,3 s | ~8 |
| `migration-003-plans-memberships-charges` | 95 | 15,9 s | ~4 |
| `follow-ups-handlers` | 68 | 14,3 s | ~5 |
| `memberships-handlers` | 76 | 14,2 s | ~3 |
| `contacts-stage` | 55 | 12,5 s | ~3 |
| `contacts-handlers` | 66 | 11,8 s | ~5 |
| `migration-004-payments-voids-closing` | 67 | 11,8 s | ~4 |
| `plans-handlers` | 61 | 9,6 s | ~4 |

¹ Conteo aproximado de pruebas con otra conexión (`BEGIN EXCLUSIVE`/`IMMEDIATE`), solo lectura, disco lleno o copia previa. El implementador lo confirma.

- El tiempo no es parejo: pruebas triviales («rechaza el origen con mayúscula») tardan hasta 2,8 s. Son picos de disco del runner, probablemente por el antivirus de Windows revisando cada archivo nuevo en la carpeta temporal.

## Punto de entrada

- Ayudante nuevo en `tests/support/` (junto a `lock-holder.ts`) para abrir una base de prueba **en memoria** con las migraciones reales.
- Los ocho archivos de la tabla.
- `vitest.config.ts` y `.github/workflows/ci.yml` (decisiones 3 y 4).

## Alcance

Entra:
- Pasar a **base en memoria** (`openDatabase(':memory:')`) las pruebas que no dependen del archivo: reglas, validaciones, contenido guardado, transacciones que se deshacen con un `TEMP TRIGGER` o un `vi.spyOn`.
- Dejar **en disco** las que sí dependen de él: otra conexión que bloquea, solo lectura, disco lleno, copia previa, abrir una base vieja y migrarla, reabrir el archivo.
- Una red de seguridad de tiempo solo en CI (decisión 3).
- Medir antes y después, en local y en CI.

No entra:
- Cambiar código de `src/`. Si una prueba solo funciona en disco por un detalle de `src/`, se reporta y no se toca.
- Quitar, saltear o debilitar pruebas.
- Cambiar el sistema del runner o pasar a Linux: la app solo corre en Windows (comentario del workflow).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Tampoco en las pruebas ni en el workflow que se toquen.

Caso normal
- La **misma cantidad de pruebas** que en `main` (1439 hoy, o las que haya al empezar) y todas pasan. Ningún `it.skip`, `it.todo` ni condición nueva que las saltee.
- Cada prueba que se pasa a memoria sigue comprobando lo mismo: mismas entradas, mismas expectativas. El diff de cada una cambia solo cómo se abre la base.
- Las pruebas de la columna «disco de verdad» siguen en disco y siguen pasando.
- `npm test` en CI baja **al menos a la mitad** (de 135 s a 65 s o menos), medido en el PR. En local no empeora.

Dato inválido o faltante
- Si una prueba en memoria da otro resultado que en disco (por ejemplo, porque WAL no existe en memoria), queda en disco y se anota por qué.

Servicio externo caído
- Una prueba que se demora por un pico del runner no hace fallar el CI mientras esté por debajo de la red de seguridad (decisión 3). Una prueba que se cuelga de verdad sigue fallando.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Tiempos de `npm test` en CI: el de `main` antes (135 s) y el del PR, con la lista de los archivos más lentos antes y después.
- Verificador independiente: recibe solo la ficha. Compara la cantidad de pruebas con `main`, revisa que ninguna se haya debilitado (por ejemplo, una prueba de bloqueo que pasó a memoria y ya no bloquea nada) y que la red de seguridad solo aplique en CI.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas, rama `chore/pruebas-rapidas-ci`. Son casi todas líneas de pruebas; si pasa de 400, se divide por archivo.
- Apunte corto al cerrar (base en memoria, por qué el disco de CI es lento, red de seguridad de tiempo).

## Decisiones de diseño (aprobadas por Gabriel el 7 dic 2026, tal como se recomendaron)

1. **Memoria por defecto, disco solo donde hace falta.** Recomendado: un ayudante `openTestDatabase()` en `tests/support/` que abre `:memory:` con las migraciones reales, y cada archivo lo usa salvo en las pruebas que necesitan el archivo. Ataca la causa: menos archivos creados, menos disco, y las pruebas corren más rápido también en local. Alternativa: solo subir el límite de tiempo, que no frena el crecimiento (93 s → 135 s en dos PR).
2. **Una sola forma de abrir.** Recomendado: el ayudante llama a `openDatabase`, no a `new Database` directo, para que las pruebas sigan pasando por el mismo código que la app (claves foráneas, migraciones, `busy_timeout`). En memoria no hay copia previa ni WAL; eso ya lo cubren las pruebas que quedan en disco.
3. **Red de seguridad de tiempo, solo en CI.** Recomendado: `testTimeout: 20_000` cuando `process.env.CI` existe, y 5 s en local como hoy. En local, una prueba lenta se sigue notando; en CI, un pico del runner no tumba el PR. Alternativa: subirlo también en local; o no poner red y confiar solo en la decisión 1.
4. **Antivirus del runner.** El antivirus de Windows revisa cada archivo nuevo, y es una causa conocida de lentitud en CI. Recomendado: **no tocarlo** en esta tarea. Con la decisión 1 casi no se crean archivos, y excluir carpetas del antivirus, aunque sea en un runner descartable, es un cambio de seguridad que se puede evaluar aparte si la decisión 1 no alcanza. Alternativa: un paso `Add-MpPreference -ExclusionPath $env:TEMP` en el workflow, que cuesta una línea.
5. **Sin cambiar `src/`.** Recomendado: si `openDatabase(':memory:')` no funciona por algo de `src/` (por ejemplo, la copia previa o el modo WAL), el implementador lo reporta y se decide aparte, en vez de cambiar el código de la app para acomodar las pruebas.

## Riesgos

- Que una prueba pase a memoria y deje de probar lo que probaba: el criterio «el diff cambia solo cómo se abre la base» y el verificador lo revisan.
- Que la red de seguridad esconda una prueba que de verdad se volvió lenta: en local el límite sigue en 5 s.
- Que el CI siga lento por otra causa: la medición antes y después lo muestra, y la decisión 4 queda como siguiente paso.
