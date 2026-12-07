# Ficha de tarea — T-21: conjunto ficticio repetible

Estado: **aprobada (7 dic 2026): decisiones 1 a 8 como se propusieron** · CRM: CD-T-21 en `docs/plan_crm.json` · Entrega 1 · Tamaño S (menos de media sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (escribe datos y crea cobros)

## Objetivo

Que Gabriel (y los agentes) puedan abrir la app en desarrollo con **un conjunto de datos ficticio, siempre igual**, sin cargarlo a mano: un contacto en cada etapa que hoy se puede alcanzar, planes, seguimientos y una membresía que inicia un día 31. Sirve para probar pantallas y para la demo de la Entrega 1 (ficha de arranque, sección 4: «un conjunto ficticio y repetible, con nombres y teléfonos inventados»). Nunca corre en la app instalada.

## Depende de

- T-14 integrada: `setNextFollowUpHandler` y la detección de atrasados.
- T-19 integrada: `convertToClientHandler` y `previewConversionHandler`.
- T-18 integrada: `createPlanHandler` y `deactivatePlanHandler`.
- Le sigue T-34 (ampliar el conjunto: cobros en cada estado, meses sin abrir y totales calculados a mano).

## Punto de entrada

- Módulo nuevo `src/main/dev/fictitious-data.ts`: una función `loadFictitiousData(db, today)` que carga el conjunto **a través de los manejadores existentes** (decisión 3), y una función pura `shouldLoadFictitiousData({ isPackaged, env })`.
- Arranque en `src/main/index.ts`: elegir el archivo de la base y llamar a la carga después de `openDatabase`.
- Pruebas: `tests/fictitious-data.test.ts`, con base en memoria y reloj fijo, como `tests/memberships-handlers.test.ts`.
- Comando documentado en `CLAUDE.md` (sección «Comandos»).

## Alcance

Entra:
- Activar la carga con una señal explícita en desarrollo (decisión 1). Sin la señal, la app arranca igual que hoy.
- Un archivo aparte para los datos ficticios, que se recrea en cada arranque con la señal (decisión 2).
- El conjunto de la sección «Contenido» (decisiones 4 a 7).
- Todo o nada: si una pieza falla, no queda un conjunto a medias (decisión 3).
- Título de la ventana con «(datos ficticios)» mientras se usa ese archivo (decisión 8).

No entra:
- Ex cliente (decisión 5): T-29 todavía no existe; lo agrega T-34.
- Cobros pagados, anulados o vencidos por pagos, y meses sin abrir: T-34, después de T-24 y T-27.
- Un botón o canal en la interfaz para cargar datos.
- Cargar datos en la app instalada (T-52 lo hace restaurando un respaldo ficticio).

## Contenido (con hoy = 2026-12-07 en las pruebas)

Planes (precios en céntimos de CRC):
- «Mensual», 2 500 000 (₡25 000), activo.
- «Pareja», 4 000 000 (₡40 000), activo.
- «Promo 2025», 1 800 000 (₡18 000), **desactivado** y sin membresías.

Contactos (nombres inventados; teléfonos de la decisión 6):
1. Lead sin teléfono ni seguimiento.
2. Contactado, con un seguimiento **atrasado** (hoy − 3 días).
3. Negociando, con un seguimiento **para hoy**.
4. Lead con seguimiento futuro (hoy + 5 días).
5. Perdido (lead → perdido en el historial).
6. Reingreso: perdido → contactado (dos filas en el historial).
7. Cliente con «Mensual» e **inicio 2026-01-31** (decisión 7).
8. Cliente con «Pareja» e inicio hoy: **1 cobro** que vence hoy.

Cobros esperados del contacto 7 con hoy = 2026-12-07 (calculados a mano con D26: el mes corto vence su último día): 11 cobros, periodos 2026-01 a 2026-11, que vencen el 31-ene, 28-feb, 31-mar, 30-abr, 31-may, 30-jun, 31-jul, 31-ago, 30-sep, 31-oct y 30-nov. El de 2026-12 vence el 31-dic y se genera desde el 24-dic, así que todavía no.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen.

Caso normal
- Con la señal y en desarrollo, la app abre el archivo ficticio con exactamente el contenido de arriba: 3 planes, 8 contactos en sus etapas, el historial de etapas, 3 seguimientos, 2 membresías y 12 cobros (con hoy = 2026-12-07).
- Las fechas de los seguimientos se calculan desde hoy, así que el atrasado siempre está atrasado y el de hoy siempre es de hoy.
- Repetible: cargar dos veces (en dos bases nuevas, mismo hoy) da el mismo contenido, comparando todo salvo los `id`.
- Cada dato pasó por las reglas de la app: ningún `INSERT` directo en el módulo (decisión 3).
- Sin la señal, la app abre `datos.db` como hoy y no toca el archivo ficticio.

Dato inválido o faltante
- En la app instalada (`isPackaged = true`) la señal se ignora: `shouldLoadFictitiousData` devuelve `false` con cualquier valor de la variable. Probado con una tabla de casos.
- Señal con un valor distinto del acordado (vacía, `0`, `false`, texto raro): no carga.
- Si un manejador devuelve `ok: false` (por ejemplo, porque una regla cambió), la carga se detiene con un mensaje que dice qué pieza falló y no queda **ningún** dato del conjunto. Probado forzando una falla a mitad.

Servicio externo caído
- Archivo ficticio bloqueado (otra instancia abierta) o carpeta de solo lectura: la app muestra el error de arranque claro que ya usa (`describeStartupError`) y no abre con datos a medias. No toca `datos.db`.
- Disco lleno a mitad de la carga: igual que la falla a mitad, no queda nada a medias.
- Se repite: arrancar dos veces seguidas con la señal deja el mismo conjunto, no el doble.

## Verificación

- `npm run verificar` con la salida real adjunta en el PR.
- Pruebas automáticas de cada criterio, con la tabla de cobros del contacto 7 escrita a mano en la prueba, no calculada con la misma función.
- Prueba manual de Gabriel: arrancar con la señal, recorrer contactos, pipeline, seguimientos y planes; cerrar, arrancar sin la señal y ver sus datos de siempre.
- Verificador independiente: recibe solo la ficha. Intenta que la carga corra en modo instalado, que duplique datos, que deje un conjunto a medias, que toque `datos.db`, y revisa a mano los 11 cobros del día 31.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- PR de menos de 400 líneas sin contar pruebas, rama `feat/conjunto-ficticio`.
- Antes del merge, Gabriel le explica el cambio a Claude. Apunte con los conceptos nuevos (variable de entorno como señal, separar datos de prueba de los de desarrollo, cargar a través de las reglas y no por SQL).

## Decisiones de diseño (aprobadas por Gabriel el 7 dic 2026, tal como se recomendaron)

1. **Cómo se activa.** Recomendado: una **variable de entorno** (`COACHDESK_DATOS_FICTICIOS=1`) leída por el proceso principal al arrancar, más un script `npm run dev:ficticio` que la pone y llama a `electron-vite dev`, sin dependencia nueva (un `.mjs` corto con `node:child_process`; `cross-env` no hace falta). Alternativas: un botón solo en desarrollo, que suma un canal y superficie en la interfaz; o un script aparte con `ELECTRON_RUN_AS_NODE`, que complica compilar el TypeScript y el módulo nativo de better-sqlite3, compilado para Electron y no para Node.
2. **Dónde se cargan los datos.** Recomendado: **un archivo aparte**, `datos-ficticios.db`, en la misma carpeta de desarrollo (`coachapp-dev`), que se borra y se crea de nuevo en cada arranque con la señal. Así es repetible de verdad y nunca toca `datos.db`, donde Gabriel prueba a mano. Borra solo ese nombre exacto y solo en desarrollo; al aprobar esta decisión queda aprobado ese borrado (CLAUDE.md pide confirmación para borrar). Alternativa: cargar en `datos.db` solo si está vacía y negarse si no; obliga a borrar `datos.db` a mano para repetir.
3. **Por las reglas, todo o nada.** Recomendado: cargar llamando a los **manejadores** (`createPlanHandler`, `createContactHandler`, `changeContactStageHandler`, `setNextFollowUpHandler`, `convertToClientHandler`…) con el `today` inyectado, dentro de **una transacción** que los envuelve. Si un manejador devuelve `ok: false`, se lanza un error con su código y la transacción se deshace. Así el conjunto nunca tiene algo que la app no podría crear, y si una regla cambia, la carga avisa. El implementador comprueba que las transacciones `.immediate()` de los manejadores funcionan anidadas (better-sqlite3 las vuelve puntos de guardado); si no, lo reporta antes de cambiar los manejadores.
4. **Fechas.** Recomendado: los seguimientos, relativos a hoy (para que «atrasado» y «hoy» sigan siéndolo); las membresías, con fechas fijas (decisión 7) o «hoy». Repetible quiere decir: mismo hoy, mismo contenido. Los cobros crecen un mes por mes, lo que es correcto.
5. **Ex cliente.** Hoy un cliente pasa a ex cliente solo al cerrar su membresía (T-29, que no existe). Recomendado: **no incluirlo** y dejarlo a T-34. Alternativa: escribirlo por SQL, lo que rompe la decisión 3 y crea un ex cliente con membresía abierta, que la app nunca produciría.
6. **Teléfonos.** Un número inventado de 8 dígitos puede ser de alguien real, y con T-22 el enlace de WhatsApp le escribiría. Recomendado: números que en Costa Rica no se asignan a abonados, **`1000 0001` a `1000 0008`** (los que empiezan con 1 son códigos cortos), que la regla de D22 acepta y guarda como `+5061000000x`. Alternativa: dejar todos sin teléfono, pero entonces no se prueba el formato ni la búsqueda por teléfono.
7. **Membresía del día 31.** Recomendado: **inicio fijo 2026-01-31**, que pasa por febrero (28) y por meses de 30 días, con un resultado fácil de calcular a mano. Alternativa: el último 31 de hace dos meses, que según el mes puede no pasar por ningún mes corto.
8. **Aviso en la ventana.** Recomendado: el título dice «CoachDesk (datos ficticios)» mientras se usa ese archivo, para no confundirlo con `datos.db`. Cuesta una línea. Alternativa: sin aviso.
9. **Mensajes de error de arranque (hallazgo del verificador, aprobado el 7 dic 2026).** La app instalada no cambia: los errores del archivo ficticio (borrar o abrir) se muestran con un FictitiousDataError propio del modo de desarrollo. Mejorar los mensajes de la app instalada, si hace falta, va en una tarea aparte.

## Riesgos

- Que corra en la app instalada: la señal se ignora si `isPackaged`, con prueba; la carpeta de producción ni siquiera es la misma.
- Que los datos ficticios se mezclen con los de prueba manual: van en otro archivo (decisión 2).
- Que el conjunto quede desactualizado cuando cambien las reglas: al pasar por los manejadores, la carga falla con un mensaje en vez de crear datos inválidos, y la prueba lo detecta en CI.
- Que un teléfono inventado sea de una persona real: decisión 6.
