# CLAUDE.md — CoachDesk (nombre provisional)

## Proyecto

- **Cliente:** interno (producto propio de Master Solution)
- **Qué resuelve:** app de escritorio para entrenadores personales; el coach maneja contactos, ventas, membresías y cobros sin internet, sin servidor y sin cuentas. Sus clientes entran a una app web aparte solo en desarrollo: ese acceso está apagado hasta resolver D18 y D32 (ADR 0003).
- **Estado:** MVP en construcción; el avance está en `docs/plan.md`
- **Responsable técnico:** Gabriel Morales · **PM:** Gabriel Morales

## Stack

- Backend: proceso principal de Electron, TypeScript estricto
- Base de datos: SQLite local cifrada, con better-sqlite3-multiple-ciphers (ADR 0002)
- Frontend: React con electron-vite
- Hosting: ninguno; instalador de Windows. El servidor de la plataforma corre solo en local (ADR 0003)
- Integraciones: enlace de WhatsApp con texto prellenado (sin API ni claves)
- Decisiones importantes: ver `docs/adr/`

## Mapa del código

```
src/
  server/         → servidor de la plataforma: permisos, publicaciones y registros
  client/         → app web del cliente (PWA)
  body/           → visor 3D del cuerpo; modelos en body-assets/
  shared/platform/ → contratos y validaciones de los tres lados
  main/           → proceso principal: ventana, canales y acceso a datos
    db/open.ts    → único lugar que abre la base de la app. Pruebas: tests/db-open.test.ts
    db/migrations/ → migraciones versionadas
    security/     → contraseña, código de recuperación, archivo de clave y arranque bloqueado
    backup/       → copias de respaldo
    restore/      → comprobar y restaurar copias
    error-log/    → registro local de errores, sin datos personales
  preload/        → puente entre interfaz y proceso principal
  renderer/       → interfaz React; no toca la base ni el disco
  shared/         → contrato de canales (ipc.ts) y nombre de la app (app-config.ts)
tests/            → pruebas de flujos críticos
docs/adr/         → registros de decisiones
docs/apuntes/     → apuntes de aprendizaje por tarea
```

Puntos de entrada frecuentes:
- Nombre visible de la app → `src/shared/app-config.ts` (se cambia solo ahí)
- Agregar un canal → `src/shared/ipc.ts`, luego `src/main/index.ts` y `src/preload/index.ts`
- Alcance, flujos y reglas → `docs/ficha_arranque.md`

## Comandos

```bash
npm ci               # instalar dependencias
node node_modules/electron/install.js   # después de cada npm ci: descarga el binario de Electron (.npmrc tiene ignore-scripts=true)
npm run dev          # correr en local
npm run dev:ficticio # correr en local con el conjunto ficticio (recrea datos-ficticios.db; no toca datos.db)
npm run plataforma   # escritorio, servidor y app del cliente con datos ficticios
npm test             # correr pruebas
npm run lint         # lint y formato (npm run format corrige)
npm run verificar    # tipos, lint, pruebas y build
npm run e2e:completo # todo de punta a punta (unos 20 minutos)
npm run instalador   # instalador de Windows en dist/
# migraciones: no hay comando; la app aplica las pendientes al abrir la base
```

## Cómo trabajar en este repo

1. Antes de cambiar código, leé la ficha de la tarea: objetivo, criterios de aceptación y verificación. Si falta alguno, preguntá antes de empezar.
2. Empezá por el punto de entrada indicado. No explores todo el repo si no hace falta.
3. Para cambios grandes (varios archivos, cambios de modelo de datos), presentá primero un plan corto y esperá aprobación.
4. Después de implementar, corré las pruebas y el lint. Usá el resultado para corregir.
5. **Regla de 2 intentos:** si el mismo error aparece después de dos correcciones, detenete. Resumí el error, qué probaste y qué decisión hace falta.
6. Al terminar, entregá: resumen del cambio, archivos tocados, comandos ejecutados con su salida real y bloqueos pendientes. Nunca digas que algo funciona sin haberlo verificado.
7. Explicá brevemente por qué tomaste cada decisión no obvia. El equipo tiene que poder entender y explicar el cambio.

## Reglas obligatorias

### Seguridad
- Nunca escribas secretos, claves o tokens en el código, en los commits ni en los logs. Van en `.env` (ignorado por git); documentá los nombres en `.env.example`.
- Nunca uses credenciales ni datos de producción. Trabajá solo con datos de prueba. El archivo de un coach es producción.
- Validá toda entrada en el servidor y verificá permisos en el backend en cada petición. Aquí el servidor es el proceso principal; hay un solo usuario, sin roles.
- Usá consultas parametrizadas. Nunca armes SQL concatenando texto.
- Tratá la salida de un LLM como dato no confiable: nada destructivo sin validación.
- Verificá la firma de los webhooks entrantes.
- No desactives `contextIsolation` ni `sandbox`. Abrí solo enlaces de WhatsApp.

### Datos
- Cambios de esquema solo con migraciones versionadas. Nunca modifiques la base a mano.
- Procesar el mismo evento dos veces no debe crear duplicados (idempotencia).
- Toda llamada externa tiene timeout y reintentos limitados.
- Nunca registres datos personales en logs.
- Los respaldos se hacen con `VACUUM INTO`, no con `db.backup()` (ADR 0002).

### Acciones que requieren aprobación humana
Pedí confirmación antes de:
- Borrar archivos, tablas o datos.
- Cambiar reglas de negocio, permisos o roles.
- Crear o correr migraciones.
- Cambiar integraciones que escriben datos en sistemas externos.
- Agregar una dependencia nueva (justificá por qué hace falta).

## Convenciones de código

- Lenguaje del código: inglés. Textos de la interfaz: español.
- **El código no lleva comentarios** (ni `//`, ni `/* */`, ni JSDoc). La intención se explica con nombres claros, pruebas y el resumen del PR. Regla de Gabriel del 30 nov 2026.
- Nombres que expliquen la intención. Nada de `data2`, `temp`, `test1`.
- Nunca silencies errores (`catch` vacío, `except: pass`). Manejalos o propagalos con contexto.
- La configuración va en `config/` o en variables de entorno, no hardcodeada. Aquí vive en `src/shared/app-config.ts`.
- No dejes código muerto ni comentado "por si acaso".
- Dinero en enteros (céntimos) con su moneda. Nunca decimales.

## Git

- Trabajá en una rama por tarea: `[tipo]/[descripcion-corta]` (ej.: `feat/filtro-prospectos`).
- Nunca hagas push a `main`.
- Commits con prefijo: `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`.
- PR pequeños (idealmente menos de 400 líneas). Si la tarea crece, proponé dividirla.

## Definición de "listo"

Una tarea está lista solo si:
- [ ] Cumple todos los criterios de aceptación de la ficha.
- [ ] Las pruebas y el lint pasan (con la salida adjunta).
- [ ] Se probaron tres casos: normal, dato inválido o faltante, y servicio externo caído (sin internet, sin WhatsApp, archivo bloqueado o disco lleno).
- [ ] No hay secretos ni datos reales en el diff.
- [ ] El resumen explica qué cambió y por qué.

## Apuntes de aprendizaje

Cuando te pidan "apuntes" al cerrar una tarea, creá `docs/apuntes/[AAAA-MM-DD]-[tarea].md` con:

1. Qué se construyó (3 líneas, sin jerga).
2. El flujo: qué pasa paso a paso cuando el usuario hace la acción principal.
3. Archivos tocados y qué hace cada uno.
4. Conceptos nuevos, explicados para un estudiante de segundo año.
5. Por qué se hizo así y no de otra forma.
6. Qué podría romperse.
7. Tres preguntas de autoevaluación, con respuestas al final.

Enfocate en lo nuevo. No repitas lo que ya está en apuntes anteriores.

## Contexto del negocio

Las reglas completas (D1 a D16) están en `docs/ficha_arranque.md`. Las esenciales:
- Lead y cliente son la misma persona con distinta etapa: lead, contactado, negociando, cliente, ex cliente o perdido.
- Pasar a cliente exige crear una membresía, que conserva el precio con que se creó.
- Un solo cobro por membresía y periodo. Se genera 7 días antes de su fecha límite, incluidos los meses en que no se abrió la app.
- «Vencido» se calcula con la fecha (desde el día siguiente a la fecha límite); no se guarda.
- Sin pagos parciales. Lo equivocado se anula con motivo, nunca se borra.

## Decisiones pendientes

Si una tarea depende de algo de esta lista, detenete y preguntá.
- D17: activación de la licencia, actualizaciones y firma del instalador.
- D18: datos de salud (Ley 8968, art. 9). Ninguna función los guarda sin criterio de un abogado.
