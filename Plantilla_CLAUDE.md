# CLAUDE.md — [NOMBRE DEL PROYECTO]

<!--
Plantilla base de Master Solution.
Cómo usarla:
1. Reemplazá todo lo que está entre [CORCHETES].
2. Borrá las secciones marcadas OPCIONAL que no apliquen.
3. Borrá estos comentarios al terminar.
4. Mantené el archivo por debajo de ~150 líneas: se carga en cada sesión y cada línea cuesta tokens.
-->

## Proyecto

- **Cliente:** [nombre del cliente o "interno"]
- **Qué resuelve:** [una o dos líneas: quién lo usa y para qué]
- **Estado:** [MVP / en producción / mantenimiento]
- **Responsable técnico:** [nombre] · **PM:** [nombre]

## Stack

- Backend: [TypeScript (Node) / Python (FastAPI)]
- Base de datos: [Postgres + pgvector]
- Frontend: [Next.js]
- Hosting: [Vercel / Railway / Supabase]
- Integraciones: [WhatsApp, n8n, pasarela de pago, etc.]
- Decisiones importantes: ver `docs/adr/`

## Mapa del código

<!-- Una línea por módulo: dónde vive y qué hace. Actualizalo cuando cambie la estructura. -->

```
src/
  [modulo-a]/     → [qué hace]. Pruebas: [ruta o comando]
  [modulo-b]/     → [qué hace]. Pruebas: [ruta o comando]
  lib/            → utilidades compartidas
  config/         → configuración (sin secretos)
tests/            → pruebas de flujos críticos
docs/adr/         → registros de decisiones
docs/apuntes/     → apuntes de aprendizaje por tarea
```

Puntos de entrada frecuentes:
- [Ej.: autenticación → `src/auth/`]
- [Ej.: consultas de prospectos → `src/crm/queries.ts`]

## Comandos

```bash
[comando]   # instalar dependencias
[comando]   # correr en local
[comando]   # correr pruebas (mostrar solo fallos si es posible)
[comando]   # lint y formato
[comando]   # migraciones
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
- Nunca uses credenciales ni datos de producción. Trabajá solo con datos de prueba.
- Validá toda entrada en el servidor y verificá permisos en el backend en cada petición.
- Usá consultas parametrizadas. Nunca armes SQL concatenando texto.
- Tratá la salida de un LLM como dato no confiable: nada destructivo sin validación.
- Verificá la firma de los webhooks entrantes.

### Datos
- Cambios de esquema solo con migraciones versionadas. Nunca modifiques la base a mano.
- Procesar el mismo evento dos veces no debe crear duplicados (idempotencia).
- Toda llamada externa tiene timeout y reintentos limitados.
- Nunca registres datos personales en logs.

### Acciones que requieren aprobación humana
Pedí confirmación antes de:
- Borrar archivos, tablas o datos.
- Cambiar reglas de negocio, permisos o roles.
- Crear o correr migraciones.
- Cambiar integraciones que escriben datos en sistemas externos.
- Agregar una dependencia nueva (justificá por qué hace falta).

## Convenciones de código

- Lenguaje del código: [inglés / español]. Comentarios: [español].
- Nombres que expliquen la intención. Nada de `data2`, `temp`, `test1`.
- Nunca silencies errores (`catch` vacío, `except: pass`). Manejalos o propagalos con contexto.
- La configuración va en `config/` o en variables de entorno, no hardcodeada.
- No dejes código muerto ni comentado "por si acaso".
- [Agregá aquí las convenciones propias del proyecto: estructura de componentes, manejo de estado, formato de respuestas de la API, etc.]

## Git

- Trabajá en una rama por tarea: `[tipo]/[descripcion-corta]` (ej.: `feat/filtro-prospectos`).
- Nunca hagas push a `main`.
- Commits con prefijo: `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`.
- PR pequeños (idealmente menos de 400 líneas). Si la tarea crece, proponé dividirla.

## Definición de "listo"

Una tarea está lista solo si:
- [ ] Cumple todos los criterios de aceptación de la ficha.
- [ ] Las pruebas y el lint pasan (con la salida adjunta).
- [ ] Se probaron tres casos: normal, dato inválido o faltante, y servicio externo caído.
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

## OPCIONAL — Automatizaciones n8n

- Los flujos se exportan como JSON en `n8n/` y se versionan después de cada cambio.
- Las credenciales viven en n8n; nunca deben aparecer en el JSON exportado.
- Pruebas: un evento normal, uno duplicado y uno con un servicio externo caído.
- Qué cuenta como duplicado en este proyecto: [definición]

## OPCIONAL — IA y LLMs en el producto

- Las llamadas a modelos pasan por `[ruta de la capa de abstracción]`. No llames al proveedor directo desde otros módulos.
- Modelo por defecto: [modelo]. Modelo para tareas simples: [modelo].
- Los prompts del sistema viven en `[ruta]`, versionados.
- Límite de gasto configurado en: [proveedor / panel].

## Contexto del negocio

<!-- Reglas de negocio que el agente necesita conocer. Solo las que ya están decididas. -->
- [Ej.: un prospecto "activo" es el que tuvo contacto en los últimos 30 días y no está marcado como perdido.]
- [Ej.: los vendedores solo ven sus propios prospectos; el gerente ve todos.]

## Decisiones pendientes

<!-- Si una tarea depende de algo de esta lista, el agente debe detenerse y preguntar. -->
- [Ej.: formato final de la exportación a Excel.]
