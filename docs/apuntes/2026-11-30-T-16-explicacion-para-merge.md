# T-16 explicado: reglas de dinero y calendario

Fecha: 2026-11-30 · PR [#5](https://github.com/egmorales1103-spec/coachapp/pull/5) · rama `feat/reglas-dinero-calendario` · ficha en [docs/tareas/T-16-reglas-dinero-calendario.md](../tareas/T-16-reglas-dinero-calendario.md)

El PR #5 está listo técnicamente: CI en verde, sin conflictos y con el código bien probado. Lo que falta antes del merge es de Gabriel: explicar el cambio y decidir 2 o 3 reglas abiertas.

| Dato | Valor |
| --- | --- |
| PR | #5 feat: reglas puras de dinero y calendario (T-16) |
| Estado | Abierto, ya **no** está en borrador. Sin conflictos con `main`. Sin revisiones ni comentarios. |
| CI | Check `verificar` en verde (26 nov, 10:01 hora de Costa Rica) sobre el último commit `da75fc5`. |
| Resultado real de CI | Lint: 28 archivos sin problemas. Pruebas: 47 de 47 (26 nuevas de T-16). Build: correcto. |
| Tamaño | 9 archivos, 679 líneas: código 270, pruebas 215, ficha y apunte 194. |

## Qué hace el cambio

T-16 agrega la "calculadora" de cobros de CoachDesk: funciones que, con los datos que reciben, responden cuánto se cobra, cuándo vence y qué cobros faltan. No tocan la base, la pantalla ni el reloj de la computadora. "Hoy" siempre entra como dato (D20), por eso dan siempre el mismo resultado y son fáciles de probar.

Todo vive en `src/shared/rules/` y se importa desde `index.ts`. Nadie usa estas funciones todavía: las conectan T-17, T-19, T-24 y otras.

| Archivo | Qué resuelve, en simple |
| --- | --- |
| `money.ts` | El precio es un entero en céntimos más su moneda (`50000.00` colones = `5000000` céntimos, `CRC`). Rechaza cero, negativos, decimales y moneda faltante. Nunca hay decimales, así no hay errores de redondeo. |
| `date.ts` | Las fechas son texto `AAAA-MM-DD`, no objetos `Date`. Un `Date` lleva hora y zona: a las 11 p. m. en Costa Rica ya es "mañana" en UTC. Con texto el día nunca se corre. Solo acepta años 2000 a 2100. |
| `membership.ts` | Revisa una membresía que viene de la pantalla. Si falta la fecha o el precio, la marca "incompleta" y devuelve **todos** los problemas juntos (D26). El día de cobro por defecto es el día de inicio. |
| `billing.ts` | El corazón: fecha límite de cada mes, qué cobros faltan por crear, cuántos se crearán (vista previa D25) y el estado de un cobro. |
| `result.ts` | Los errores esperados ("precio con decimales") se devuelven como respuesta, no como excepción. Quien llama está obligado a revisarlos. |
| `tests/rules.test.ts` | 26 pruebas: cada una es una regla escrita como ejemplo. |

## Las reglas con ejemplos

Todos estos ejemplos salen tal cual de las pruebas del PR, así que lo que dice esta tabla es lo que el código hace hoy.

| Regla | Ejemplo | Resultado |
| --- | --- | --- |
| Día 31 en meses cortos (D4, D26) | Membresía que cobra el 31 | Abril vence el 30, febrero el 28 (el 29 si es bisiesto, 2028) y marzo vuelve al 31. |
| El cobro nace 7 días antes (D4) | Vence el 1 de febrero | El 24 de enero todavía no existe; el 25 de enero ya se crea. |
| Meses sin abrir la app (D2) | Inicio 31 ene, ya existe el cobro de enero, se abre el 30 abr | Crea de una vez febrero (28), marzo (31) y abril (30). |
| Sin duplicados | Abrir la app dos veces el mismo día | La segunda vez no crea nada. |
| Anulado ocupa su lugar (D27) | Febrero se anuló | No se vuelve a crear febrero. Quien llama debe pasar también los periodos anulados. |
| Primer mes (D5) | Inicio 15 ene, día editado a 10 | Enero vence el 15; febrero en adelante el 10. |
| Vista previa (D25) | Inicio 15 ene, hoy 10 mar | Avisa que se crearán 3 cobros: enero, febrero y marzo. |
| Reloj retrocedido (D20) | Última vez 5 feb, hoy dice 1 feb | No crea nada y muestra: "revisá el reloj". Un cobro con fecha equivocada es peor que uno tarde. |
| Estado del cobro (D3, D11) | Vence el 10 mar | El 9 y el 10: pendiente. El 11: vencido. Con fecha de pago: pagado. Anulado: anulado. |
| Dato inconsistente (D27) | Pagado y anulado a la vez | Devuelve error en vez de elegir uno. |

El estado del cobro nunca se guarda: se calcula cada vez con las fechas (D3). Así no puede quedar desactualizado.

## Revisión contra los criterios

Tres criterios se cumplen y dos quedan a medias por proceso, no por el código.

| Criterio | Cumple | Evidencia |
| --- | --- | --- |
| Ficha antes de empezar | A medias | La ficha existe y es completa, pero entró en un commit aparte después del código, ya con el resultado del verificador. Desde git no se puede demostrar que existía antes. |
| Pruebas y lint en verde | Sí | CI `verificar`: lint 28 archivos sin problemas, 47 de 47 pruebas, build correcto. |
| Salida real en el PR | A medias | La descripción resume ("47 pruebas en verde") pero no pega la salida real, que es lo que pide la ficha. Está en el [log de CI](https://github.com/egmorales1103-spec/coachapp/actions/runs/45854666692/job/140029791738). |
| Tres casos probados | Sí | Normal: día 31, 7 días, meses sin abrir. Dato inválido: precio, moneda, fecha, membresía incompleta. Falla externa: no hay servicios; se prueba reloj retrocedido y zonas horarias opuestas. |
| Sin secretos ni datos reales | Sí | No hay claves ni datos de clientes. Precios y fechas de prueba son inventados. `.env.example` solo tiene comentarios. |

Hallazgos del código (ninguno bloquea el merge):

1. **`generateCharges` confía en que "hoy" ya viene validado.** El límite 2000–2100 protege la fecha de la membresía, pero no el "hoy" ni la "última vez". T-24 debería pasarlos por `parseIsoDate` antes de llamar. Conviene anotarlo en la ficha de T-24.
2. **La prueba de zonas horarias es débil.** El código solo usa funciones UTC, así que pasaría igual. No es un error; solo no prueba mucho.
3. **Tamaño: 679 líneas, más del límite de 400.** El PR propone dividir en código + pruebas y ficha + apunte. Lo decide Gabriel.
4. **El riesgo de los anulados es real.** Si T-17 o T-24 olvidan pasar los periodos anulados, se vuelven a cobrar. Está documentado en el código y en la ficha.

Los 3 hallazgos del verificador independiente (año 9999, pago vacío, membresía nula) están corregidos y tienen prueba.

## Decisiones antes del merge

Las preguntas abiertas de la ficha son reglas de negocio: el código eligió la opción más segura, pero no están escritas en el plan.

- [ ] **Primer mes con el día editado.** Hoy el primer mes siempre vence el día de inicio (D5), aunque el coach cambie el día antes de que exista ese cobro. ¿Está bien?
- [ ] **Monedas.** Hoy acepta cualquier código de 3 letras. ¿Solo CRC y USD?
- [ ] **Pagado y anulado a la vez.** Hoy es un error. ¿Lo dejamos así?
- [ ] **Dividir el PR.** ¿Se integra como está (679 líneas) o se parte en dos?
- [ ] **Salida real en el PR.** ¿Se pega la salida de CI como comentario en el PR?

El cierre de membresía (D28) queda para T-29 y no bloquea este PR.

## Guion para explicarlo antes del merge

1. Este PR agrega las reglas que deciden el dinero y el calendario: cuánto cuesta, cuándo vence cada mes y qué cobros faltan. Todavía no las usa nadie.
2. Son funciones puras: no leen la base, la pantalla ni el reloj. "Hoy" se les pasa como dato, por eso siempre dan lo mismo y se pueden probar.
3. El dinero va en céntimos enteros con su moneda, nunca con decimales. Las fechas van como texto `AAAA-MM-DD` para que la zona horaria no corra el día.
4. Si el mes no tiene el día de cobro (31 en abril), vence el último día. El cobro aparece 7 días antes de vencer.
5. Al abrir la app, se crean de una vez los cobros de los meses que falten, sin duplicar y sin revivir los anulados.
6. Si el reloj de la computadora va hacia atrás, no se crea nada y se avisa.
7. El estado (pendiente, vencido, pagado, anulado) se calcula siempre, no se guarda. Vencido empieza el día después de la fecha límite.
8. Riesgo a vigilar: quien guarde los cobros (T-17, T-24) debe pasar también los anulados y validar "hoy".
