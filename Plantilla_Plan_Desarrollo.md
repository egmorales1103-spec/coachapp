# Plan de desarrollo — [NOMBRE DEL PROYECTO]

<!--
Plantilla base de Master Solution (Manual de Desarrollo v1.1, apartado «Plan de desarrollo»).
Cómo usarla:
1. La llena el agente planificador en modo de planificación, a partir de docs/ficha-arranque.md y CLAUDE.md.
2. Se guarda como docs/plan.md en el repositorio.
3. El PM la revisa, responde las decisiones pendientes y la aprueba antes de pasar tareas al tablero.
4. Se actualiza al cerrar cada entrega y con cada cambio de alcance (tabla del final).
Borrá estos comentarios al terminar.
-->

Versión: [n] · Aprobó: [PM] · Fecha: [AAAA-MM-DD]

## Entregas

<!-- De 2 a 5. Cada una dura de 1 a 2 semanas y termina en algo que el cliente puede probar. -->

| # | Qué puede hacer el usuario al final | Criterio de cierre | Demo |
|---|---|---|---|
| 0 | Cimientos: [flujo mínimo de punta a punta] | Paso cero completo y [flujo] probado | [fecha] |
| 1 | [Flujo principal] | [criterio] | [fecha] |
| 2 | [Complemento de más valor] | [criterio] | [fecha] |
| Cierre | Usar el sistema en producción | Alertas, backups probados, plan para volver atrás y documento de entrega | [fecha] |

## Decisiones pendientes

<!-- Toda regla de negocio que no esté en la ficha. Las tareas que dependen de una decisión no pasan a «Lista» hasta resolverla. -->

| Decisión | Dueño | Fecha límite | Bloquea |
|---|---|---|---|
| [pregunta] | [PM / cliente / líder técnico] | [fecha] | [T-xx] |

## Tareas

<!-- Tamaño: S (menos de media sesión), M (una sesión). Una L se divide antes de pasar a «Lista». -->

### Entrega 0

- [ ] T-01 [título] · S · depende de: — · verificador: no
- [ ] T-02 [título] · M · depende de: T-01 · verificador: no

### Entrega 1

- [ ] T-03 [título] · M · depende de: [decisión o tarea] · verificador: [sí, si toca permisos, dinero o datos]

## Orden y paralelismo

<!-- Máximo 2 tareas en curso a la vez. Si dos tareas comparten una regla, se acuerda primero la regla o el contrato. -->

- [Qué va primero y por qué]
- [Qué avanza en paralelo y qué contrato se acuerda antes]

## Riesgos

<!-- Máximo cinco. Lo riesgoso va en las primeras entregas. -->

| Riesgo | Señal temprana | Plan B |
|---|---|---|
| [qué puede salir mal] | [cómo nos enteramos pronto] | [qué hacemos] |

## Preguntas para el PM antes de aprobar

- [pregunta]

## Cambios al plan

| Fecha | Cambio | Motivo | Aprobó |
|---|---|---|---|
