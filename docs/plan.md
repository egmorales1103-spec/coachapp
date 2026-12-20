# Plan de desarrollo — CoachDesk (nombre provisional)

Versión: 3 · Aprobó: Gabriel Morales · Fecha: 2026-11-22

Sale de la [ficha de arranque](ficha_arranque.md), el [CLAUDE.md](../CLAUDE.md) y los ADR [0001](adr/0001-stack.md) y [0002](adr/0002-proteccion-de-datos.md). Las reglas D1 a D16 están en la ficha y acá no se repiten.

## Entregas

Se trabaja por tareas, no por horas. La demo de cada entrega se hace al integrar su última tarea. La semana es solo una referencia, contada desde la primera tarea, y supone 4 sesiones de trabajo por semana y unas 6 tareas integradas por semana (una o dos por sesión). Al cerrar la Entrega 0 se compara con el ritmo real; después de 20 a 30 tareas se recalibra con el registro de «Medición» del manual.

| # | Qué puede hacer el usuario al final | Criterio de cierre | Demo |
|---|---|---|---|
| 0 | **Cimientos.** Crear un contacto con su nombre, verlo en una lista y encontrarlo al reabrir la app | El PR 1 está integrado y el paso cero queda completo, salvo la protección de `main` (D19, aplazada). Crear y listar probado en CI. Sin nombre no se guarda. Una migración que falla se deshace y la copia previa se puede abrir | Al integrar T-02 a T-09 (8 tareas). Ref.: semana 1 |
| 1 | **Flujo principal.** Llevar un lead por el pipeline hasta cliente, con plan, membresía y primer cobro | Criterio de éxito 1: el recorrido completo, sin internet y sin volver a escribir datos. Si la conversión falla a la mitad, no se guarda nada. Las pantallas usan la guía visual aprobada (T-55). Verificador sin hallazgos abiertos | Al integrar T-10 a T-22, T-55 y T-56 (15 tareas). Ref.: semana 3 |
| 2 | **Cobros, recordatorio y dashboard.** Cobrar cada mes, registrar pagos, recordar por WhatsApp y ver los cinco datos | Criterio 2: abrir dos veces el mismo día no cambia la cantidad de cobros. Criterio 3: el dashboard coincide con los totales calculados a mano del conjunto ficticio. Incluye inicio el día 31, varios meses sin abrir y cobros anulados. Verificador sin hallazgos abiertos | Al integrar T-23 a T-36 (14 tareas). Ref.: semana 5 |
| 3 | **Respaldo y protección.** Respaldar, restaurar y proteger los datos con contraseña y código de recuperación | Criterio 4: se borra el archivo de prueba, se restaura y todo vuelve a estar, con la base cifrada. Abre con la contraseña y con el código; rechaza los incorrectos. Disco lleno y archivo bloqueado avisan y conservan la copia anterior. Verificador sin hallazgos abiertos | Al integrar T-37 a T-46 (10 tareas). Ref.: semana 7 |
| Cierre | Instalar y usar la versión final en otra computadora, con datos ficticios | Los cuatro criterios y los siete flujos probados en la app instalada. Restauración hecha en otra computadora física. Vuelta atrás ensayada. Registro de errores sin datos personales. Documento de entrega aceptado. `main` protegida (T-01). Todo con datos ficticios | Al integrar T-01, T-47 y T-49 a T-54 (8 tareas). Ref.: semana 9 |

## Decisiones aprobadas (23 de noviembre de 2026)

Aprobadas por el PM tal como las recomendó el planificador y anotadas en la ficha de arranque. Desbloquean las tareas de la última columna.

| Decisión | Regla aprobada | Desbloquea |
|---|---|---|
| **D20 Qué es «hoy»** | Fecha local de Windows. Si el reloj retrocedió, avisar y no generar cobros | T-14, T-16, T-24 |
| **D21 Cambios de etapa** | Se puede saltar o retroceder entre lead, contactado y negociando; se convierte desde cualquiera de las tres. Un ex cliente o un perdido reingresa primero (D10) | T-13 |
| **D22 Datos del contacto** | Lista corta y fija con «otro»; 8 dígitos se toman como +506 y el resto lleva código de país; ningún dato más | T-10, T-11 |
| **D23 Seguimientos y leads nuevos** | Fecha opcional y nota corta, uno próximo a la vez; los perdidos no cuentan como atrasados; un reingreso no es lead nuevo | T-10, T-14, T-35 |
| **D24 Planes** | Nombre y precio mayor que cero; un plan usado se desactiva y no se borra; sin descuentos en el MVP | T-17, T-18 |
| **D25 Inicio y membresías repetidas** | Se acepta fecha de inicio pasada o futura, mostrando antes cuántos cobros se crearán; «membresía igual» = misma persona y mismo plan | T-16, T-17, T-19 |
| **D26 Periodo y fecha límite editable** | Mes calendario; se edita el día de la membresía y solo afecta periodos sin cobro, salvo el primer mes, que vence el día de inicio; es incompleta si su fecha o precio no son válidos | T-16, T-17, T-25, T-30 |
| **D27 Pagos y anulaciones** | Anular un pago devuelve el cobro a pendiente o vencido; un cobro pagado no se anula sin anular antes su pago, y la base no acepta un cobro pagado y anulado a la vez; un anulado ocupa su periodo y no se vuelve a generar; se corrige deshaciendo la anulación con motivo; sin fecha de pago futura | T-23, T-26, T-27 |
| **D28 Cierre de membresía** | Se cierra hoy o antes; se genera lo que falte hasta el cierre; se muestran los cobros posteriores y el coach decide cuáles anula; se puede pasar a ex cliente después; una cerrada no se reabre, se abre otra | T-23, T-29 |
| **D29 Mensaje de WhatsApp** | Un solo texto fijo, con nombre, monto y fecha límite; el coach no lo edita | T-32 |
| **D30 Copias** | No cuentan entre las 10; en la carpeta de datos, las últimas 3 de cada tipo; si la carpeta no está, avisar y reintentar al abrir. En desarrollo no se borra ninguna. Las previas a migrar conservan la más reciente de cada una de las últimas 3 versiones de la base y se podan solo tras migrar bien (11 dic 2026, T-38) | T-37, T-40 |
| **D31 Contraseña** | 10 caracteres; tras usar el código, contraseña y código nuevos; un respaldo viejo se abre con la contraseña de su día | T-43, T-44 |

## Decisiones pendientes

Son reglas que la ficha no responde. Al aprobarse pasan a la ficha (D20 a D31 ya están en la sección anterior) y, si hace falta, al CLAUDE.md. Las tareas que dependen de una no pasan a «Lista» hasta resolverla. «Rec.» es una recomendación del planificador, no una regla.

| Decisión | Dueño | Fecha límite | Bloquea |
|---|---|---|---|
| **D19 Proteger `main`.** El repo es privado en cuenta gratuita y GitHub no lo permite. **El PM decidió seguir sin protección de momento.** El manual la marca como obligatoria para entregar, así que queda abierta: a) GitHub Pro gratis con el paquete para estudiantes, si calificás; b) hacer público el repo (expone el código que se va a vender y el manual interno, también en el historial); c) pagar GitHub Pro; d) otro servicio que proteja ramas gratis. Rec.: intentar (a); comprobar requisitos y condiciones antes de decidir | PM | Antes del Cierre | T-01 |
| **D32 Ley 8968.** ¿Aplica al coach y a Master Solution? ¿Cómo se informa y se guarda el consentimiento: en la app o en papel? ¿Cómo se borran los datos de una persona sin perder pagos, si nada se borra (D11)? ¿Y los que quedan en los respaldos? Consultar con tiempo, porque tarda | PM, con un abogado | Antes de que un coach real use la app | T-48 |
| **D17 Licencia y distribución** (ficha) | PM | Antes de vender | Ninguna tarea del plan; bloquea la venta |
| **D18 Datos de salud** (ficha) | PM, con un abogado | Antes de las fases futuras | Ninguna tarea del plan; nada los guarda |

## Tareas

- **Tamaño:** S, menos de media sesión; M, una sesión. No hay tareas L. Todas caben en un PR de menos de 400 líneas, con sus pruebas. Si una crece, se divide.
- **Verificador:** sí, en toda regla u operación que guarda, copia o saca datos, o que toca dinero. No, en pantallas que solo usan canales ya verificados y en documentos. La excepción es T-45, por el acceso.
- **Aprobación humana:** las migraciones (T-07, T-10, T-17, T-23) y la librería nueva (T-42), antes de crearlas o correrlas.
- **Revisión humana:** toda tarea de cobros, pagos, reglas de negocio, migraciones, respaldo y restauración (ficha, sección 6). Quien aprueba debe poder explicarla.
- **Siempre:** cada tarea hereda de la ficha los casos «falta un dato», «falla» y «se repite» de su flujo. Antes del merge, Gabriel le explica el cambio a Claude; si hay conceptos nuevos, se escribe el apunte.

### Entrega 0

- [x] T-02 Revisar, poder explicar e integrar el PR 1 (paso cero) · S · depende de: aprobación del plan · verificador: no
- [x] T-03 Integrar por PR este plan, el Manual v1.1 y la plantilla del plan, y corregir las citas al v1.0 · S · depende de: T-02 · verificador: no
- [ ] T-04 Crear el tablero (Por definir, Lista, En curso con límite 2, En revisión con límite 3, Integrada y Entregada) y cargar las Entregas 0 y 1 · S · depende de: aprobación del plan · verificador: no
- [x] T-05 Aplicar migraciones versionadas al abrir; frenar con un mensaje claro si una falla o la base es de una versión más nueva · M · depende de: T-02 · verificador: sí
- [x] T-06 Copiar la base con `VACUUM INTO` antes de migrar una base existente y probar la vuelta atrás · S · depende de: T-05 · verificador: sí
- [x] T-07 Migración 1: contacto mínimo (nombre y etapa lead), con la regla «sin nombre no se guarda» · S · depende de: T-06 · verificador: sí
- [x] T-08 Canales para crear y listar contactos, con validación en el proceso principal y errores claros · S · depende de: T-07 · verificador: sí
- [x] T-09 Pantalla mínima para crear y listar contactos · S · depende de: T-08 · verificador: no

### Entrega 1

- [x] T-10 Migración 2: datos del contacto, historial de etapas y seguimientos · S · depende de: T-09, D22, D23 · verificador: sí
- [x] T-11 Reglas y canales de contacto: crear, editar, normalizar el teléfono y avisar si ya existe · M · depende de: T-10, D22 · verificador: sí
- [x] T-55 Definir la estética con guía: referencias y skills de diseño que elige el PM; paleta, tipografía, espaciado y componentes base, en `docs/diseno.md`, con una maqueta de la pantalla de contactos. Fuentes e íconos gratis y guardados dentro de la app, porque funciona sin internet · M · depende de: — · verificador: no
- [x] T-56 Aplicar la base visual: colores y tipografía como variables, y componentes base (botón, campo, tabla, aviso y estado vacío) usados en la pantalla de T-09. Si hace falta una librería, se justifica y se aprueba antes · M · depende de: T-09, T-55 · verificador: no
- [x] T-12 Pantallas de contactos: lista, detalle, alta, edición y búsqueda por nombre o teléfono, en tres PR (T-12a, T-12b y T-12c) · M · depende de: T-11, T-56 · verificador: no
- [x] T-13 Regla pura de etapas y canal para mover, con historial; sin membresía no se pasa a cliente · M · depende de: T-10, D21 · verificador: sí
- [x] T-14 Reglas y canal de seguimientos: registrar, fijar el próximo y detectar atrasados · S · depende de: T-10, D20, D23 · verificador: sí
- [x] T-15 Pantalla del pipeline: etapas, movimientos, seguimientos y reingreso, en cuatro PR (T-15a etapa, T-15b seguimientos del contacto, T-15c tablero, T-15d sección «Seguimientos»); junto a la nota del seguimiento, una advertencia informativa sobre datos de salud (D18) · M · depende de: T-13, T-14 · verificador: no
- [x] T-16 Reglas puras de dinero y calendario: céntimos con moneda, fecha límite, día 31, periodos faltantes y estado del cobro · M · depende de: T-02, D20, D25, D26 · verificador: sí
- [x] T-17 Migración 3: planes, membresías y cobros, con un solo cobro por membresía y periodo · M · depende de: T-10, T-16, D24, D25, D26 · verificador: sí
- [x] T-18 Reglas y canales de planes: crear, editar y lo que D24 defina para los planes en uso · S · depende de: T-17, D24 · verificador: sí
- [x] T-19 Convertir a cliente en una sola transacción: membresía, los cobros que ya tocan (desde el inicio hasta hoy) y etapa; avisar si ya hay una igual · M · depende de: T-13, T-18, D25 · verificador: sí
- [x] T-20 Pantallas de planes y de conversión, con los cobros de la persona, en tres PR (T-20a planes, T-20b canal de lectura y sección de membresías y cobros, T-20c conversión) · M · depende de: T-12, T-19 · verificador: sí en T-20b, por el canal nuevo que muestra montos
- [x] T-21 Cargar un conjunto ficticio repetible, solo en desarrollo: un lead en cada etapa y una membresía del día 31 · S · depende de: T-14, T-19 · verificador: sí
- [x] T-22 Prueba corta: abrir WhatsApp con un texto y ver qué se detecta sin internet y sin WhatsApp · S · depende de: T-02 · verificador: no
- [x] T-57 Fijar un `busy_timeout` corto al abrir la base, para que un archivo bloqueado por otro programa dé el mensaje de error enseguida en vez de congelar la app unos 5 s (hallazgo del verificador de T-14) · S · depende de: T-05 · verificador: sí
- [ ] T-59 Rechazar como vacío el nombre de un contacto formado solo por marcas invisibles (U+034F, selectores de variación), como el nombre del plan en T-18 (hallazgo del verificador de T-18) · S · depende de: T-11 · verificador: sí
- [x] T-60 Guardar la causa técnica de las fallas inesperadas de los canales (sin datos personales), en todos los módulos a la vez: contactos, seguimientos, planes y membresías (hallazgo del verificador de T-19) · S · depende de: T-19 · verificador: sí
- [x] T-61 Acelerar las pruebas de la migración 3, que crean una base en disco por prueba y en el Windows de GitHub rozan el límite de 5 s (falló una vez en el PR #47); abrirlas en memoria o subir el límite solo ahí · S · depende de: T-17 · verificador: no

### Entrega 2

- [x] T-23 Migración 4: pagos, anulaciones con motivo y cierre de membresía; una restricción impide guardar un cobro pagado y anulado a la vez · S · depende de: T-17, D27, D28 · verificador: sí
- [x] T-24 Generar al abrir los cobros que falten, en una transacción y sin duplicar · M · depende de: T-19, T-23, D20 · verificador: sí
- [x] T-25 Generar también al cambiar el día con la app abierta y avisar qué membresías se omitieron · S · depende de: T-24, D26 · verificador: sí
- [x] T-26 Registrar un pago; rechazarlo sin fecha o si el cobro ya está pagado · S · depende de: T-23, D27 · verificador: sí
- [x] T-27 Anular pagos y cobros con motivo, sin borrar nada · M · depende de: T-26, D27 · verificador: sí
- [x] T-28a Canal de lectura `charges:list`: cobros de todos los clientes por estado, con cantidad y total · S · depende de: T-24, T-27 · verificador: sí
- [x] T-28b Pantalla de cobros: lista por estado, pagar y anular · M · depende de: T-28a · verificador: no
- [x] T-29 Cerrar una membresía y preguntar si pasa a ex cliente; su deuda se mantiene · M · depende de: T-13, T-24, T-27, D28 · verificador: sí
- [x] T-30 Editar la fecha límite de una membresía · S · depende de: T-24, D26 · verificador: sí
- [x] T-31 Pantalla de la membresía: fecha límite, cierre y deuda · S · depende de: T-20, T-29, T-30 · verificador: no
- [x] T-32 Armar el recordatorio y su canal: teléfono válido, solo enlaces de WhatsApp, avisos de falla y ningún dato modificado · M · depende de: T-11, T-17, T-22, D29 · verificador: sí
- [x] T-33 Botón de recordatorio en cobros pendientes y vencidos, desactivado con motivo si falta teléfono · S · depende de: T-28b, T-32 · verificador: no
- [x] T-34 Ampliar el conjunto ficticio: cobros en cada estado, meses sin abrir y totales calculados a mano · S · depende de: T-21, T-24, T-27 · verificador: sí
- [x] T-35 Calcular los cinco datos del dashboard y su canal de solo lectura · M · depende de: T-14, T-34, D23 · verificador: sí
- [x] T-36 Pantalla del dashboard, con estado vacío y error sin montos a medias · S · depende de: T-35 · verificador: no
- [ ] T-58 Arrastrar tarjetas en el pipeline para mover de etapa, con la regla de T-13, alternativa con teclado y la confirmación de perdido · S · depende de: T-15 · verificador: no
- [ ] T-62 Que `parseIsoDate` diga que una fecha está fuera del rango aceptado (2000 a 2100) en vez de «la fecha no existe en el calendario», en todos los canales que validan fechas (pregunta del verificador de T-26) · S · depende de: T-16 · verificador: no
- [ ] T-63 Unificar la lectura de «hoy»: seguimientos tiene su propia `readToday` con otro código (`clock-invalid`) y otro mensaje; decidir uno y usar la de `src/main/handler-input.ts` en todos los canales (hallazgo de la integración de T-24 y T-26) · S · depende de: T-14, T-26 · verificador: no
- [ ] T-64 Que las acciones de Cobros no queden cortadas ni fuera de la tarjeta (la tabla ya era más ancha antes de T-33) y decidir el ancho mínimo de la ventana (hallazgo del verificador de T-33) · S · depende de: T-28b, T-33 · verificador: no

### Entrega 3

- [x] T-37 Reglas puras de copias: nombre con fecha, una por día de uso y cuáles se conservan · S · depende de: T-06, D30 · verificador: sí
- [x] T-38 Elegir carpeta y respaldar al abrir; comprobar la copia nueva antes de quitar una vieja · M · depende de: T-37 · verificador: sí
- [x] T-39 Pantalla de carpeta y estado del respaldo, con recordatorio si falta y aviso visible si falla · S · depende de: T-38 · verificador: no
- [x] T-40 Restaurar: comprobar la copia, copiar los datos actuales, reemplazar, migrar y reabrir · M · depende de: T-05, T-38, D30 · verificador: sí
- [x] T-41 Pantalla para elegir una copia, confirmar y restaurar · S · depende de: T-40 · verificador: no
- [x] T-42 Cambiar a la librería del ADR 0002, abrir con clave y comprobar que carga en la app instalada · M · depende de: T-06 · verificador: sí
- [x] T-43 Archivo de clave protegido por la contraseña y por el código, con pruebas · M · depende de: T-02, D31 · verificador: sí
- [x] T-44 Arranque con contraseña: crearla, desbloquear y recuperar; antes de eso no se lee ni se genera nada · M · depende de: T-24, T-38, T-42, T-43, D31 · verificador: sí · ficha en `docs/tareas/T-43-a-T-46-contrasena-y-cifrado.md`; dos PR: T-44a (motor) y T-44b (canales y arranque bloqueado, enciende el cifrado), este último después de T-46a y T-46b
- [x] T-45 Pantallas de contraseña y código, con el aviso de que sin ambos los datos se pierden · M · depende de: T-44 (T-44b) · verificador: sí · dos PR en paralelo: T-45a (puerta y desbloquear) y T-45b (crear y recuperar)
- [x] T-46 Respaldar, restaurar y copiar antes de migrar con la base cifrada; cada copia lleva su archivo de clave · M · depende de: T-40, T-43, T-44a (T-44b depende de T-46a y T-46b) · verificador: sí · tres PR: T-46a (copias con clave), T-46b (restaurar con clave) y T-46c (pantalla)

### Cierre

- [x] T-47 Registro local de errores sin datos personales · M · depende de: T-08 · verificador: sí
- [x] T-49 Generar el instalador candidato y probarlo sin internet en una computadora limpia · S · depende de: T-47 y todas las tareas de las Entregas 0 a 3 · verificador: no · **cerrada con advertencia: sin probar en computadora limpia ni sin internet**
- [x] T-65 Cerrar el modo de depuración en la app instalada (observación 3 de T-49) · S · depende de: T-49 · verificador: sí
- [ ] T-66 Rechazar los parámetros de Chromium que lanzan programas ajenos (`--gpu-launcher`, `--no-sandbox` y otros; hallazgo H1 del verificador de T-65) · S · depende de: T-65 · verificador: sí · ficha propuesta, sin aprobar
- [ ] T-50 Ensayar una actualización con datos y la vuelta atrás: versión anterior más copia previa · M · depende de: T-49, T-65 · verificador: sí · ficha propuesta, sin aprobar
- [ ] T-51 Restaurar un respaldo en otra computadora física, con la contraseña y con el código · S · depende de: T-49 · verificador: sí
- [ ] T-52 Recorrer los cuatro criterios y los siete flujos en la app instalada: normal, dato inválido y falla externa · M · depende de: T-49 · verificador: sí
- [ ] T-53 Documento de entrega y guía del coach: instalación, uso, respaldo, pérdida de contraseña, vuelta atrás y soporte · S · depende de: T-50, T-51, T-52 · verificador: no
- [ ] T-01 Proteger `main` (PR y CI en verde obligatorios) y comprobar que rechaza un push directo · S · depende de: D19 · verificador: no
- [ ] T-54 Cerrar la versión final con datos ficticios: revisar el checklist del manual, guardar el instalador y registrar la aprobación · S · depende de: T-01, T-53 · verificador: no

### Antes de un coach real (fuera de las entregas)

Además de esta tarea, hace falta D32 resuelta. El cifrado (D15) ya llega en la Entrega 3.

- [ ] T-48 Consultar, corregir y borrar los datos de una persona según D32 · M · depende de: T-27, D32 · verificador: sí

### Cobertura de la ficha

| Flujo (sección 3) | Tareas |
|---|---|
| Registrar y seguir un contacto | T-07 a T-15 |
| Convertir a cliente | T-13, T-18 a T-20 |
| Generar cobros | T-16, T-17, T-24, T-25, T-30 |
| Registrar un pago | T-26 a T-28 |
| Recordar por WhatsApp | T-22, T-32, T-33 |
| Ver el dashboard | T-34 a T-36 |
| Respaldar y restaurar | T-37 a T-41, T-46 |

El criterio de éxito 1 se prueba en la Entrega 1; el 2 y el 3, en la 2; el 4, en la 3. T-52 repite los cuatro en la app instalada.

## Orden y paralelismo

**Límites.** Máximo 2 tareas en curso y 3 en revisión. En la Entrega 0 conviene una por vez. Ir en paralelo permite implementar; las dos revisiones siguen pasando por la misma persona.

**Orden**

- `main` sigue sin protección por decisión del PM (D19). Mientras tanto, la regla se cumple a mano: todo cambio entra por PR, con el CI en verde, y nadie hace push directo. T-01 se hace antes de cerrar.
- El orden de construcción respeta la ficha: contactos → CRM → dashboard → respaldo.
- Lo riesgoso se adelanta donde se puede: migraciones con copia previa (Entrega 0), reglas de cobro sin pantalla (T-16) y prueba de WhatsApp (T-22), ambas en la Entrega 1. El cifrado va antes del Cierre.
- Dentro de cada función: migración → regla pura con pruebas → canal → pantalla. Cada capa se puede revisar y explicar sola.
- El frontend no es una fase aparte: cada entrega cierra con sus pantallas. La estética (T-55) no es código ni depende de otra tarea, así que puede empezar ya, en paralelo con la Entrega 0. La base visual (T-56) va antes de las pantallas reales (T-12), para no rehacerlas.
- Las migraciones van de a una y en orden. Nunca hay dos en paralelo.
- Al cerrar cada entrega desde la 1, se genera y guarda el instalador. El anterior se usa en T-50.
- T-52 carga los datos de ejemplo en la app instalada restaurando un respaldo ficticio.
- T-48 queda fuera de las entregas. Cuando se integre, se genera otro instalador y se repiten T-50, T-51 y T-52 antes de dárselo a un coach real.

**Qué puede avanzar en paralelo**

| Entrega | Pista A | Pista B |
|---|---|---|
| 0 | T-05 → T-06 → T-07 → T-08 → T-09 | T-03, T-04 |
| 1 | T-10 → T-11 → T-56 → T-12 | T-16; después de T-10, T-13 o T-14. T-22 cuando haya lugar |
| 2 | T-23 → T-24 → T-25 | T-32; después de T-23, T-26 → T-27 |
| 3 | T-37 → T-38 → T-40 | T-42 y T-43, de a una |
| Cierre | T-47 → T-49 → T-50 → T-53 | T-01; después T-51 y T-52, de a una |

**Contratos que se acuerdan antes**

| Contrato | Antes de | Lo comparten |
|---|---|---|
| Forma de los canales y de los errores; si dos tareas tocan `src/shared/ipc.ts`, se integra una primero | T-08 | Todas las tareas con canal |
| Cambios de etapa permitidos (D21) | T-13 | T-13, T-19, T-29 |
| «Hoy», periodo, fecha límite y estado del cobro (D20, D25, D26) | T-16 | T-17, T-19, T-24, T-28, T-30, T-32, T-35 |
| Qué cuenta como pagado y como anulado (D27) | T-23 | T-24, T-27, T-28, T-35. Una prueba confirma que la lista de cobros y el dashboard suman lo mismo |
| Qué es una copia válida y con qué archivos viaja (D30, D31) | T-37; la parte de la clave, antes de T-43 | T-38, T-40, T-46 |

## Riesgos

| Riesgo | Señal temprana | Plan B |
|---|---|---|
| Una sola persona construye, aprende y revisa: una entrega pasa de dos semanas o se aprueba sin entender | Menos de 5 tareas integradas en una semana, 3 PR en revisión, uno que espera más de 3 días o un cambio que Gabriel no puede explicar | Bajar a una tarea en curso. Mover complementos a la siguiente entrega. Si no alcanza, partir el plan en dos, con aprobación del PM |
| Reglas de cobro mal definidas: cobros duplicados, de más o faltantes | Una prueba necesita una regla que no está escrita, o el verificador obtiene otro total | Parar, decidir la regla y corregirla en T-16 antes de seguir con pantallas |
| Pérdida de datos al migrar, restaurar o cifrar | Una copia no abre, o los datos difieren antes y después | Volver a la copia y a la versión anterior. No avanzar hasta que el verificador lo repita sin fallas |
| La librería cifrada o una versión nueva de Electron no funciona en la app instalada | Falla el CI, el instalador o la apertura en T-42 | Mantener la última versión que funciona y revisar el ADR 0002. Ningún coach real mientras tanto |
| Se rompe `main`, porque nada impide un push directo ni un merge con el CI en rojo | Un commit en `main` sin PR, o CI en rojo en `main` | Revertir con un PR antes de seguir y adelantar T-01 |

## Preguntas para el PM antes de aprobar

Ninguna abierta. El respaldo queda después del dashboard, como en la ficha.

## Cambios al plan

| Fecha | Cambio | Motivo | Aprobó |
|---|---|---|---|
| 2026-11-22 | Creación de la versión 1 (borrador) | Plan inicial | — |
| 2026-11-22 | Versión 2: demos por tareas y semanas de referencia; D19 aplazada y T-01 al Cierre; el Cierre es la versión final con datos ficticios; T-48 y D32 pasan a «antes de un coach real»; alcance de las demos aceptado | Respuestas del PM | Gabriel Morales |
| 2026-11-22 | Plan aprobado, con el respaldo después del dashboard | Aprobación del PM | Gabriel Morales |
| 2026-11-23 | Versión 3: se agregan T-55 (estética) y T-56 (base visual) a la Entrega 1; T-12 depende de T-56 | El plan no tenía diseño visual | Gabriel Morales |
| 2026-11-23 | Decisiones D20 a D31 aprobadas con las recomendaciones del plan y anotadas en la ficha; pasan de pendientes a aprobadas | Respuesta del PM | Gabriel Morales |
| 2026-12-02 | T-12 incluye la búsqueda por nombre o teléfono (tercer PR, T-12c). La advertencia de datos de salud pasa de T-12 a T-15, junto a la nota del seguimiento, porque el contacto no tiene notas (T-10, decisión 3) | Decisiones de la ficha de T-12 | Gabriel Morales |
| 2026-12-02 | Se agrega T-57 (`busy_timeout` corto al abrir la base) a la Entrega 1 | Hallazgo del verificador de T-14; queda fuera de T-14 | Gabriel Morales |
| 2026-12-02 | Se marcan como integradas, en este archivo y en `plan_crm.json`, las tareas que ya están en `main`: T-02, T-03, T-05 a T-14, T-16, T-55, T-56 y T-57. Se agrega T-57 a `plan_crm.json` | El plan no reflejaba el estado real | Gabriel Morales |
| 2026-12-04 | Se marca T-20 como integrada (PR #44 a #48; T-20a y T-20c en dos PR cada una por tamaño), en este archivo y en `plan_crm.json`. Se agrega T-61 (pruebas de la migración 3 lentas en CI) a la Entrega 1, en este archivo y en `plan_crm.json`. Decisión que toca otra tarea: T-23 debe pasar pagos y anulaciones a `chargeStatus` en `memberships:listForContact`, que hoy los da por vacíos | Cierre de T-20; falla de CI del PR #47 | Gabriel Morales |
| 2026-12-04 | T-20 se divide en tres PR y suma un canal de lectura de membresías y cobros (`memberships:listForContact`) con verificador; el precio se escribe en colones enteros, sin céntimos | Decisiones de la ficha de T-20 | Gabriel Morales |
| 2026-12-04 | Se marca T-19 como integrada (PR #42), en este archivo y en `plan_crm.json`; su texto dice «los cobros que ya tocan (desde el inicio hasta hoy)» en vez de «primer cobro» (decisión 2 de su ficha). Se agrega T-60 (causa técnica de las fallas inesperadas, sin datos personales) a la Entrega 1, en este archivo y en `plan_crm.json`. Decisión de la ficha que toca otra tarea: T-23 debe hacer que «membresía igual» cuente solo las abiertas | Cierre de T-19; hallazgo de su verificador | Gabriel Morales |
| 2026-12-04 | Se marca T-18 como integrada (PR #40), en este archivo y en `plan_crm.json`. Se agrega T-59 (nombre de contacto con solo marcas invisibles) a la Entrega 1, en este archivo y en `plan_crm.json` | Cierre de T-18; hallazgo de su verificador | Gabriel Morales |
| 2026-12-04 | Se marca T-17 como integrada (PR #38), en este archivo y en `plan_crm.json`. Decisiones de la ficha que tocan otras tareas: T-18 frena en el proceso principal los nombres de plan repetidos con tildes o eñes (la base solo ignora mayúsculas en letras sin tilde); T-23 agrega `closed_on` con el índice único de «membresía igual activa» y la última fecha de apertura (D20); T-24 no usa `INSERT OR REPLACE` | Cierre de T-17 | Gabriel Morales |
| 2026-12-03 | Se marca T-15 como integrada (PR #33, #34, #35 y #36), en este archivo y en `plan_crm.json`. T-15c fue en un solo PR de unas 1150 líneas y T-15d de unas 660, por decisión del PM | Cierre de T-15 | Gabriel Morales |
| 2026-12-03 | T-15 se divide en cuatro PR y suma la sección «Seguimientos» (T-15d); el historial de etapas no se muestra en el MVP; la advertencia de salud es informativa, sin prohibir. Se agrega T-58 (arrastrar tarjetas) a la Entrega 2, en este archivo y en `plan_crm.json` | Decisiones de la ficha de T-15 | Gabriel Morales |
| 2026-12-03 | Preguntas abiertas de T-16 decididas: el primer mes vence el día de inicio aunque se edite el día (D26), solo CRC (D12), pagado y anulado a la vez es un error y T-23 lo impide en la base (D27), y un día editado anterior al inicio no agrega cobro | Respuesta del PM en el hilo de T-16 | Gabriel Morales |
| 2026-12-07 | Se marcan como integradas T-21 (PR #50) y T-22 (PR #4), en este archivo y en `plan_crm.json`. Decisión de la ficha de T-21 que toca otra tarea: el ex cliente queda para T-34, porque solo se llega a él cerrando una membresía (T-29). Los PR #47 y #50 fallaron en CI por pruebas que se pasaron de 5 s en el Windows de GitHub, en archivos distintos; T-61 debe cubrir todas las pruebas, no solo las de la migración 3 | Cierre de T-21; T-22 ya estaba en `main`; fallas de CI | Gabriel Morales |
| 2026-12-07 | Se marca T-23 como integrada (PR #51), en este archivo y en `plan_crm.json`. Decisiones de su ficha que tocan otras tareas: T-26 y T-27 escriben la columna de estado y el evento de `charge_events` en la misma transacción; T-27 cuenta el largo del motivo en caracteres Unicode, no con `.length` (decisión 12); T-24 actualiza la única fila de `app_state`, que siempre existe (decisión 11); un id explícito extremo que trabe `AUTOINCREMENT` es un riesgo aceptado en todas las tablas (decisión 14) | Cierre de T-23 | Gabriel Morales |
| 2026-12-07 | Se marca T-61 como integrada (PR #54), en este archivo y en `plan_crm.json`, con el alcance ampliado a todas las pruebas lentas: los 8 archivos que abrían una base en disco por prueba pasan a memoria salvo las que necesitan el archivo, y el límite por prueba es de 20 s solo en CI. `npm test` en CI bajó de 135 s a 37 s. Regla para las pruebas nuevas: bloqueo, solo lectura, disco lleno, copia previa o reabrir van con `openOnDisk()` | Cierre de T-61 | Gabriel Morales |
| 2026-12-08 | Se marcan como integradas T-24 (PR #56) y T-26 (PR #57), en este archivo y en `plan_crm.json`; T-25 y T-27 pasan a «en curso» en `plan_crm.json`. Se agregan T-62 (mensaje para fechas fuera de 2000–2100) y T-63 (unificar la lectura de «hoy» en seguimientos) a la Entrega 2, en este archivo y en `plan_crm.json`. Decisiones de las fichas que tocan otras tareas: T-25 muestra el informe de T-24 (omitidas, reloj atrasado y falla) y no hay salida para un reloj que estuvo adelantado (decisión 5 de T-24, riesgo aceptado); T-27 reutiliza el módulo `src/main/charges/` y expone funciones de repositorio sin transacción propia para T-29; `readToday` y `readId` viven en `src/main/handler-input.ts` | Cierre de T-24 y T-26; hallazgos de sus verificadores | Gabriel Morales |
| 2026-12-08 | Se marcan como integradas T-25 (PR #60) y T-27 (PR #59), en este archivo y en `plan_crm.json`. T-27 se integró con unas 990 líneas (72 % pruebas) y T-25 con unas 429 de código, por decisión del PM. Decisiones de las fichas que tocan otras tareas: T-28 muestra `reason-invalid` (motivo con un carácter que no se puede guardar); T-29 anula los cobros posteriores con `voidCharge` de `src/main/charges/voids.ts` dentro de su propia transacción, sin abrir una por cobro; T-30 decide si al corregir una membresía omitida sus cobros se generan en el momento, porque hoy un día con omitidas cuenta como resuelto; T-47 registra una excepción al avisar a la interfaz desde el vigilante del día (hallazgo D2 del verificador de T-25); una fecha de pago de más de 100 caracteres da `date-format` sin limpiarse (arreglo de la limpieza cuadrática en T-27) | Cierre de T-25 y T-27; hallazgos de sus verificadores | Gabriel Morales |
| 2026-12-09 | Se aprueban las fichas de T-28, T-29 y T-30 con todas sus decisiones recomendadas. T-28 se divide en T-28a (canal `charges:list`, verificador: sí, porque muestra montos de todos los clientes) y T-28b (pantalla, verificador: no). T-30 empieza cuando T-29 esté integrada (reutiliza `findMembershipById`). T-29 puede pasar de 400 líneas (hasta unas 750 si cerca del 60 % son pruebas) | Respuesta del PM | Gabriel Morales |
| 2026-12-09 | Se marcan como integradas T-28a (PR #64), T-29 (PR #63), T-30 (PR #65) y T-28b (PR #66 y #67, dividida en pantalla de solo lectura y acciones), en este archivo y en `plan_crm.json`, donde T-28 pasa a ser T-28a y T-28b y T-33 depende de T-28b. Tamaños: T-29 unas 1080 líneas (58 % pruebas), aceptado por el PM; T-28b unas 950 en dos PR. Decisiones de las fichas que tocan otras tareas: **T-31** muestra la deuda de la vista previa del cierre (hasta la fecha de cierre) y la de la lista (que cuenta además los cobros posteriores sin anular), y updateDay no avisa del reloj atrasado si el día es el mismo; **T-33** pone el botón en la columna de acciones de la pantalla de cobros, y la fila no trae el teléfono; **T-34** arma el ex cliente cerrando la membresía con memberships:close o con contacts:becomeFormerClient, y sus totales a mano deben coincidir con el `totalCents` de `charges:list`; **T-35** suma con `sumChargeAmounts` (`src/main/charges/totals.ts`) y una prueba confirma que dashboard y lista coinciden. El historial de etapas no guarda el motivo `membership-closed` (lo exige la regla `canChangeStage`, como en T-19), sin migración. Pendiente: la prueba manual por IPC real con Electron de T-29 y T-30 | Gabriel Morales |
| 2026-12-10 | Se marcan como integradas T-31 (PR #73 a #77, dividida en cinco por tamaño), T-32 (PR #70), T-33 (PR #72) y T-34 (PR #71), en este archivo y en `plan_crm.json`. Se agrega T-64 (ancho de la tabla de Cobros) a la Entrega 2, en este archivo y en `plan_crm.json`. Decisiones que tocan otras tareas: el texto final de D29 es «Hola {nombre}: te escribo para recordarte el pago de {monto}, con fecha límite el {fecha}. ¡Gracias!»; `charges:list` trae `reminder_blocked_by` en cada fila; **T-35** compara con los totales a mano del conjunto ficticio con «hoy» = 2026-12-07, en cantidad y céntimos: por cobrar 22 y 61 000 000; vencido 20 y 54 500 000; pagado 2 y 6 500 000; anulado 1 y 4 000 000; todos 25 y 71 500 000 (en la app real coinciden solo del 1 al 23 de diciembre de 2026). La sección de etapa cambia su texto a «Podés pasarlo a ex cliente cuando no le quede ninguna membresía activa.». Los canales de cierre y cambio de día de T-29 y T-30 ya se probaron con Electron real al verificar T-31. Pendiente: probar el botón con WhatsApp real (incluye el caso 1 de T-22) y revisar si «Fecha de cierre» se ve como día/mes en un Windows en español (en la prueba salió mes/día). Límites conocidos sin tarea: cambiar de sección mientras WhatsApp abre permite abrirlo dos veces; activar el recordatorio con Enter pierde el foco | Cierre de T-31 a T-34; hallazgos de sus verificadores | Gabriel Morales |
| 2026-12-11 | Se aprueba la ficha de T-35 a T-38 con sus 17 decisiones recomendadas. T-37 y T-38 (Entrega 3) avanzan en una segunda pista, en paralelo con T-35 y T-36; la demo de la Entrega 2 sigue siendo al integrar T-36. T-38 va en dos PR (copia diaria y canales), guarda la carpeta elegida en `respaldo.json` fuera de la base (sin migración), respalda también al cambiar el día con la app abierta y no respalda el conjunto ficticio. Decisiones que tocan otras tareas: **T-35** agrega al conjunto ficticio un lead nuevo y un pago con fecha de hoy, y la tabla de totales a mano con «hoy» = 2026-12-07 pasa a: por cobrar 21 y 58 500 000; vencido 19 y 52 000 000; pagado 3 y 9 000 000; anulado 1 y 4 000 000; todos 25 y 71 500 000; **T-36** es la sección «Inicio», la primera al abrir; **T-40** usa el nombre de copia previa a restaurar de T-37 y `writeVerifiedCopy`; **T-46** cambia solo `writeVerifiedCopy` para llevar el archivo de clave | Ficha de T-35 a T-38 | Gabriel Morales |
| 2026-12-11 | Se marcan como integradas T-35 (PR #80), T-37 (PR #81) y T-36 (PR #82), en este archivo y en `plan_crm.json`. T-38 queda en curso: su PR 1 (copia diaria, unas 380 líneas sin pruebas) está integrado en #83 y falta el PR 2 (canales para elegir la carpeta); se marca al integrarlo. Decisiones y hallazgos que tocan otras tareas: el criterio de «archivo bloqueado» de **T-35** se reescribe (en WAL, otro programa escribiendo no impide leer; si no se puede leer, `dashboard-load-failed` sin datos); el subtítulo de error de **T-36** dice «No se pudo cargar»; **D30** cambia para las copias previas a migrar: se conserva la más reciente de cada una de las últimas 3 versiones y solo se podan tras migrar bien, porque con una migración que fallaba cuatro aperturas borraban la copia para volver al instalador anterior; con una copia fechada después de la recién hecha (reloj atrasado) no se borra ninguna de ese tipo; **T-40** numera la copia previa a restaurar con el número más alto del día más 1 y usa `preRestoreCopyName` y `writeVerifiedCopy` (`src/main/backup/verified-copy.ts`, no pisa un destino existente, tampoco con otras mayúsculas); **T-46** cambia solo `writeVerifiedCopy` para llevar el archivo de clave; **T-47** registra, sin la ruta, la falla del respaldo y la de la poda. La carpeta elegida vive en `respaldo.json`, sin migración. Límites conocidos sin tarea: con una actualización que siga fallando las copias previas se acumulan sin tope; un `.parcial` de otro día queda hasta borrarlo a mano; si el reloj estuvo adelantado no se borra ninguna copia de ese tipo hasta esa fecha y nada lo avisa; Inicio vuelve a «Cargando…» cada minuto si la generación de cobros falla de forma continua y tras «Ir a Contactos» el foco queda en el cuerpo de la página. Pendiente: prueba del respaldo con una USB real y con OneDrive | Cierre de T-35 a T-37; hallazgos de sus verificadores | Gabriel Morales |
| 2026-12-11 | Se marca como integrada T-38 (PR #83 y #85, dividida en dos por tamaño: copia diaria y canales), en este archivo y en `plan_crm.json`; cierra la Entrega 2 salvo T-58, T-62, T-63 y T-64. Decisiones y hallazgos que tocan otras tareas: **T-39** usa los canales `backup:getStatus`, `backup:chooseFolder` y `backup:runNow`, que no reciben argumentos (la carpeta solo la elige el diálogo del proceso principal) y devuelven `BackupStatus` con `folder`, `lastBackupOn` (solo copias diarias con fecha de hoy o anterior), `lastAttempt` y `today`; los resultados `no-folder`, `folder-missing` y `backup-failed` traen su mensaje en español, sin la ruta; elegir una carpeta válida respalda de inmediato y un fallo del respaldo al elegir llega como `ok` con `lastAttempt`; **T-39** debe avisar de forma visible que, si el reloj estuvo adelantado, las copias se acumulan sin aviso; la carpeta se rechaza si es de red, la de datos o una subcarpeta suya (incluidas las que empiezan por `..`), y al leer `respaldo.json` esas mismas carpetas se ignoran como «sin carpeta» sin sobrescribir el archivo; las rutas se comparan resolviendo el ancestro que exista (un nombre corto de Windows o un alias no engañan); **T-40** además comprueba que el destino no exista antes de renombrar y reutiliza `removeSurplusCopies` y `listFileNames` (`src/main/backup/folder.ts`) para la clase previa a restaurar. El PR #85 falló una vez en CI por una comparación de rutas con el nombre corto `RUNNER~1` y se corrigió en la misma rama. Límites conocidos sin tarea: una carpeta que contiene a la de datos se acepta; `COACHAPP-RESPALDO-<hoy>.DB` en mayúsculas no cuenta como copia de hoy. Pendiente: prueba con una USB real y con OneDrive o Google Drive | Cierre de T-38; hallazgos de sus verificadores | Gabriel Morales |
| 2026-12-11 | Se aprueba la ficha de T-39 a T-42 con sus 24 decisiones recomendadas. Dos tandas: primero T-39 (pantalla «Respaldo» con aviso global) en paralelo con T-40 (restaurar, en dos PR: motor y canales); después T-41 (pantalla para restaurar) en paralelo con T-42 (librería cifrada). T-42 espera a que T-40 esté integrada porque su cambio mecánico de imports toca los mismos archivos. **Aprobar la ficha aprueba la dependencia nueva `better-sqlite3-multiple-ciphers` 13.2.0** (MIT), que reemplaza a `better-sqlite3`; T-42 comprueba el binario de Windows y los tipos y se detiene si fallan. Los datos actuales siguen sin cifrar hasta T-44 | Ficha de T-39 a T-42 | Gabriel Morales |
| 2026-12-12 | Se marcan como integradas T-39 (PR #88), T-40 (PR #89 y #90, dividida en dos por tamaño), T-41 (PR #92) y T-42 (PR #91), en este archivo y en `plan_crm.json`. Decisiones y hallazgos que tocan otras tareas: **T-43 y T-44** reciben el tipo `DatabaseKey` (32 bytes, `src/main/db/database-key.ts`) y el error `wrong-key-or-corrupt`; `openDatabase` acepta una clave opcional con SQLCipher 4 y clave cruda, y una base cifrada abierta sin clave da el error crudo de SQLite (T-44 decide qué le dice al coach); **T-46** cambia `writeVerifiedCopy`, la comprobación de la copia de T-40 y la copia previa a migrar para abrir con clave (hoy abren sin clave, así que con clave y migraciones pendientes la copia previa falla de forma segura); **T-49** instala el instalador candidato; **T-51** usa `restore:chooseFile` en la otra computadora. En T-41 el aviso de «versión anterior» usa la versión más alta de la lista como referencia (no sale si solo hay copias previas a actualizar; la migración y su copia previa se hacen igual) y, si la llamada de restaurar se rechaza o no responde, la pantalla se desbloquea a los 8 s. T-41 pasó de 400 líneas (unas 680 de código con CSS), aceptado por Gabriel. Pendiente: instalar el instalador real y comprobar que los datos de prueba siguen ahí (T-42), probar la restauración con una USB real (T-41) y las capturas con Playwright de T-41. Límites conocidos sin tarea: disco lleno y carpeta de solo lectura reales sin probar al crear una base cifrada | Cierre de T-39 a T-42; hallazgos de sus verificadores | Gabriel Morales |
| 2026-12-13 | Se aprueba la ficha de T-43 a T-46 con sus 31 decisiones recomendadas y las 6 preguntas respondidas con la recomendación. **Aprobar la decisión 13 es aprobar el borrado automático de la copia sin cifrar** que queda al cifrar los datos existentes (se borra en la siguiente apertura desbloqueada que abre bien la base; las copias viejas sin cifrar no se tocan). Tres tareas se dividen por tamaño: T-44 (a y b), T-45 (a y b) y T-46 (a, b y c). **Cambia el orden del plan:** T-46a depende de T-43 y no de T-44; T-44b, que enciende el cifrado, se integra después de T-46a y T-46b, para que nunca haya un `main` con datos cifrados y el respaldo fallando. Tandas: T-43; T-44a con T-46a; T-46b; T-44b con T-46c; T-45a con T-45b. Decisiones que tocan otras tareas: **T-49** instala el candidato y crea la contraseña; **T-50** ensaya la vuelta atrás con una copia previa a migrar cifrada y su `.clave`; **T-51** crea primero la contraseña en la otra computadora y restaura con «Buscar otra copia…». D31 se lee como mínimo 10 y máximo 128 caracteres; no hay «Cambiar contraseña» en el MVP. Antes de T-44b, Gabriel instala el instalador de T-42 y guarda una copia de `%APPDATA%\coachapp-dev`. Al cerrar hay que actualizar el ADR 0002 («desarrollo sin cifrado» y `rekey`) y el CLAUDE.md (stack, mapa con `backup/`, `restore/` y `security/`, y migraciones) | Ficha de T-43 a T-46 | Gabriel Morales |
| 2026-12-13 | Se marca como integrada T-43 (PR #95), en este archivo y en `plan_crm.json`. El PR pasó de las 400 líneas (unas 450 sin pruebas) y Gabriel lo aceptó. Dos observaciones del verificador se corrigieron (`rewrapKey` siempre rechaza con promesa; la contraseña rechaza caracteres de control e invisibles, salvo U+200D entre dos emoji); tres quedaron como límites conocidos sin tarea: `ı` se acepta como `1` en el código, `writeKeyFile` no valida la forma del archivo que recibe y los parámetros de scrypt no van en el dato asociado de GCM. Decisiones que tocan otras tareas: **T-44a** usa `createKeyMaterial`, `unlockWithPassword`, `unlockWithRecoveryCode`, `rewrapKey`, `readKeyFile` y `writeKeyFile` de `src/main/security/key-file.ts` (los errores son `KeyFileError` con `kind`; `rewrapKey` es `async`) y `checkNewPassword`, `normalizeRecoveryCode` y `generateRecoveryCode`; **T-49** vuelve a medir scrypt con parámetros de producción en la computadora limpia (en Electron con la máquina ocupada salió 800 a 1284 ms; plan B, N = 2^16). T-44a y T-46a van en dos worktrees nuevos (`C:\dev\coachapp-t44a` y `C:\dev\coachapp-t46`), porque el `npm run dev` abierto en `C:\dev\coachapp` trababa su `node_modules`. Pendiente: cerrar ese `npm run dev` y correr `npm ci` en `C:\dev\coachapp` | Cierre de T-43; hallazgos de su verificador | Gabriel Morales |
| 2026-12-16 | Se marcan como integradas T-44 (PR #98, #99 y #103) y T-46 (PR #97, #100, #101 y #102), en este archivo y en `plan_crm.json`. **El cifrado queda encendido**; hasta que entre T-45 no se genera instalador. T-44a y T-46b se partieron en dos por tamaño. Gabriel dio por probado el instalador antes de T-44b y aceptó el copiador propio para restaurar copias sin cifrar (anotado en el ADR 0002). Queda por probar a mano con una USB real. |
| 2026-12-17 | Se aprueba la ficha de T-47 con sus 7 decisiones recomendadas y se marcan como integradas T-47 (PR #108, #110 y #111) y T-60, que T-47 absorbe, en este archivo y en `plan_crm.json`. El #109 se integró por accidente en la rama del #108 y el #110 lo reemplazó. Además se registran la falla del preload, la falta de espacio al restaurar y la causa de una generación de cobros fallida. Decisiones y límites que tocan otras tareas: **T-49** comprueba `errores.log` en el instalador real; **T-53** explica al coach dónde está el archivo. Sin línea: datos guardados dañados que no vienen de un `catch` y una restauración con la fecha de hoy inválida. Las fichas de T-49 y T-50 quedan propuestas, sin aprobar | Cierre de T-47 | Gabriel Morales |
| 2026-12-17 | Se cierra T-49 **con advertencia**, en este archivo y en `plan_crm.json`: el instalador 0.1.0 se probó solo en la computadora de desarrollo, porque no hay otra disponible. No cumple el criterio de la ficha (computadora limpia, sin internet). Antes de dárselo a un coach real hay que hacer esa prueba. Se cierra antes que T-59, T-62, T-63 y T-64: si se integran, hay que generar otro candidato. **T-51** sigue necesitando otra computadora | No hay computadora limpia disponible | Gabriel Morales |
| 2026-12-17 | Se agrega T-65 (cerrar el modo de depuración en la app instalada) al Cierre, en este archivo y en `plan_crm.json`. Su ficha queda propuesta, sin aprobar | Observación del verificador de T-49 | Gabriel Morales |
| 2026-12-17 | Se aprueba la ficha de T-65 con sus 4 decisiones recomendadas y la tarea queda **en pausa**: el código está hecho en la rama `feat/cerrar-modo-de-depuracion`, pero la ventana de 0.1.1 salió en blanco algunas veces y la verificación independiente no se completó. No se entrega el instalador 0.1.1. **T-50** sigue esperando: debe partir del instalador que salga de T-65 | Hallazgo al verificar T-65 | Gabriel Morales |
| 2026-12-19 | Se retoma T-65. La ventana en blanco no es de 0.1.1: con una ventana que tapa la app a propósito, 0.1.0 y 0.1.1 salen en blanco 20 de 20 veces mientras están tapadas y 0 veces en la pantalla real. La prueba del 17 dic capturaba ventanas que quedaban detrás de otra. Sigue la verificación independiente con la medición corregida. El destello blanco al arrancar queda como posible tarea aparte, sin agregar | Experimento con la ventana tapada | Gabriel Morales |
| 2026-12-20 | Se marca T-65 como integrada (PR #117), en este archivo y en `plan_crm.json`: instalador 0.1.1, verificador independiente sin hallazgos que bloqueen y prueba manual de Gabriel encima de 0.1.0. Hereda la advertencia de T-49: sin probar en computadora limpia ni sin internet. Se agrega T-66 (rechazar `--gpu-launcher`, `--no-sandbox` y otros lanzadores de Chromium) al Cierre, con ficha propuesta, porque con `--no-sandbox --gpu-launcher` la app ejecuta un programa ajeno, igual que en 0.1.0. **T-50** puede empezar desde 0.1.1 | Cierre de T-65; hallazgo H1 de su verificador | Gabriel Morales |
| 2026-12-20 | Se marca T-45 como integrada (PR #105, T-45a, y #107, T-45b, del 16 dic 2026), en este archivo y en `plan_crm.json`, con su apunte. Se había integrado sin cerrarla en el plan. Cada PR pasó por el verificador independiente; los menores que anotan sus descripciones quedan sin tarea propia | Revisión del plan | Gabriel Morales |
| 2026-12-20 | Se actualiza la ficha propuesta de T-50 después de T-65: parte del candidato 0.1.1, las versiones de ensayo pasan a 0.1.2-ensayo.1 y 0.1.2-ensayo.2, el ensayo automático lanza el paquete con `USERPROFILE` en una carpeta temporal y suma la decisión 5 (ensayo real en la computadora de Gabriel, con los datos apartados). T-50 pasa a depender también de T-65, en este archivo y en `plan_crm.json` | T-65 integrada | Gabriel Morales |
