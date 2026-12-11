# Ficha de arranque — CoachDesk (nombre provisional)

- **Tipo de proyecto:** software a medida (ficha completa, sección 2 del Manual de Desarrollo v1.1)
- **Cliente:** interno, producto propio de Master Solution
- **PM y responsable técnico:** Gabriel Morales (D16)
- **Fecha:** 21 de noviembre de 2026 · **Estado:** aprobada el 22 de noviembre de 2026
- **Diagrama:** [diagrama_flujo_app.html](diagrama_flujo_app.html), aprobado el 21 de noviembre de 2026

Las marcas **(D1), (D2)…** remiten a las decisiones de la sección 2. D1 a D16 están aprobadas.

## 1. Resultado

| Pregunta | Respuesta |
|---|---|
| Quién lo usa | Solo el coach: entrenador personal presencial u online, en su computadora con Windows. Sus clientes nunca entran. |
| Qué problema resuelve | Maneja en un solo lugar sus contactos, ventas, membresías y cobros, sin internet, sin cuentas y sin suscripción. |
| Cómo se vende | Como licencia. |

Sabremos que funciona cuando, con datos de ejemplo y **sin internet**:

1. Un lead recorre el pipeline hasta cliente, con plan y membresía, sin volver a escribir sus datos.
2. Abrir la app dos veces el mismo día no duplica ningún cobro.
3. Los montos del dashboard coinciden con los cobros y pagos registrados.
4. Tras borrar el archivo de datos de prueba, se restaura un respaldo y todo vuelve a estar.

El recordatorio de WhatsApp es lo único que necesita internet.

## 2. Alcance

**Primera entrega (MVP), en este orden:**

1. Base de contactos: una persona con distinta etapa, origen y seguimiento.
2. CRM: pipeline, planes, membresías mensuales, cobros, pago manual y recordatorio por WhatsApp.
3. Dashboard: ingresos, por cobrar, vencidos, leads nuevos y seguimientos atrasados.
4. Respaldo automático y restauración. No estaba en la descripción; lo exige el manual (regla 5 de las diez).

**Después:** biblioteca de ejercicios, constructor de rutinas, exportación a PDF y progreso con gráficas.

**Fuera de alcance:** pasarela de pago, facturación electrónica, correos automáticos, multiusuario y sincronización en la nube. Un pago registrado en la app no es un comprobante fiscal.

### Decisiones aprobadas (22 de noviembre de 2026)

| # | Decisión | Regla | Afecta |
|---|---|---|---|
| D1 | Respaldo | Una copia completa del archivo SQLite por cada día de uso, al abrir la app, en una carpeta que elige el coach; se conservan las últimas 10 | Entrega |
| D2 | Meses sin abrir la app | Generar todos los cobros que falten; también al cambiar el día con la app abierta | Cobros |
| D3 | Cuándo vence un cobro | Al día siguiente de su fecha límite, sin días de gracia. «Vencido» se calcula, no se guarda | Cobros |
| D4 | Fecha límite y cuándo nace el cobro | Fecha límite: mismo día del mes en que inicia la membresía, editable; si el mes no lo tiene, el último día. El cobro se genera 7 días antes; si naciera el mismo día, «pendiente» duraría un día y «por cobrar» saldría casi siempre en cero | Membresías y cobros |
| D5 | Primer mes | El cobro se genera al crear la membresía y vence el día de inicio | Membresías |
| D6 | Pausas y cambio de plan | Sin pausas en el MVP; cambiar de plan es cerrar una membresía y abrir otra | Membresías |
| D7 | Cambio de precio de un plan | La membresía conserva el precio con el que se creó | Membresías |
| D8 | Cliente y membresía | Pasar a «cliente» exige crear membresía; al cerrar la última, la app pregunta si pasa a «ex cliente» | Pipeline |
| D9 | Deuda de un ex cliente | Se mantiene hasta que se pague o se anule | Cobros |
| D10 | Reingreso | El coach elige «contactado» o «negociando»; se conserva el historial | Pipeline |
| D11 | Pagos parciales y errores | Sin parciales. Un pago o cobro equivocado se anula con motivo, nunca se borra | Cobros |
| D12 | Moneda | La pantalla usa colones, pero cada monto guarda su moneda desde el inicio. Montos en enteros (céntimos). Por ahora solo se acepta CRC (3 dic 2026, T-16) | Modelo de datos |
| D13 | Periodo del dashboard | Ingresos (por fecha de pago) y leads nuevos: mes actual. Lo demás: situación de hoy | Dashboard |
| D14 | Recordatorio | Botón manual en cobros pendientes y vencidos, con una plantilla de mensaje | Recordatorio |
| D15 | Protección de datos | Sin cifrado durante el desarrollo con datos ficticios; cifrado con contraseña y código de recuperación antes de un coach real ([ADR 0002](adr/0002-proteccion-de-datos.md)) | Entrega a un coach real |
| D16 | Equipo y plazo | Gabriel es PM, desarrolla, revisa y mantiene. Sin fecha de entrega definida y con presupuesto casi nulo: solo herramientas gratuitas | Todo el proyecto |

### Decisiones aprobadas (23 de noviembre de 2026)

| # | Decisión | Regla | Afecta |
|---|---|---|---|
| D20 | Qué es «hoy» | Fecha local de Windows. Si el reloj retrocedió, avisar y no generar cobros. Un reloj adelantado no se puede detectar | Cobros, dashboard |
| D21 | Cambios de etapa | Se puede saltar o retroceder entre lead, contactado y negociando, y convertir desde cualquiera de las tres. Un perdido o ex cliente reingresa primero (D10) | Pipeline |
| D22 | Datos del contacto | Lista corta y fija con «otro». Teléfono de 8 dígitos = +506; el resto lleva código de país. Ningún dato más | Contactos |
| D23 | Seguimientos y leads nuevos | Fecha opcional y nota corta; uno próximo a la vez. Los perdidos no cuentan como atrasados. Un reingreso no es lead nuevo | Seguimientos, dashboard |
| D24 | Planes | Nombre y precio mayor que cero. Un plan usado se desactiva, no se borra. Sin descuentos en el MVP | Planes |
| D25 | Inicio y membresías repetidas | Se acepta fecha de inicio pasada o futura; antes de confirmar se muestra cuántos cobros se crearán. «Membresía igual» = misma persona y mismo plan | Membresías |
| D26 | Periodo y fecha límite editable | Periodo = mes calendario. Se edita el día de la membresía y solo afecta periodos sin cobro, salvo el primer mes, que siempre vence el día de inicio (D5); un día editado anterior al inicio no agrega cobro en ese mes (3 dic 2026, T-16). Es incompleta si su fecha o precio no son válidos | Membresías, cobros |
| D27 | Pagos y anulaciones | Anular un pago devuelve el cobro a pendiente o vencido. Un cobro pagado no se anula sin anular antes su pago; pagado y anulado a la vez es un dato inconsistente que la base no acepta (3 dic 2026, T-16 y T-23). Un anulado ocupa su periodo; la app no lo vuelve a generar. Se corrige deshaciendo la anulación con motivo. No se acepta fecha de pago futura | Cobros, pagos |
| D28 | Cierre de membresía | Se cierra hoy o antes; se generan los cobros que falten hasta el cierre. Los posteriores se muestran y el coach decide cuáles anular. Sí se puede pasar a ex cliente después. Una cerrada no se reabre; se abre otra | Membresías |
| D29 | Mensaje de WhatsApp | Un solo texto fijo, con nombre, monto y fecha límite. El coach no lo edita | Recordatorio |
| D30 | Copias | Las copias previas a migrar o restaurar no cuentan entre las 10. Se guardan en la carpeta de datos, las últimas 3 de cada tipo. Si la carpeta no está, avisar y reintentar. En desarrollo no se borra ninguna copia. Las previas a migrar conservan la más reciente de cada una de las últimas 3 versiones de la base y se podan solo tras migrar bien (11 dic 2026, T-38) | Respaldo |
| D31 | Contraseña | 10 caracteres. Tras usar el código de recuperación, la contraseña y el código se cambian. Un respaldo viejo se abre con la contraseña de su día | Protección |

### Decisiones pendientes

Ninguna tarea que dependa de una de estas decisiones empieza antes de que quede aprobada.

| # | Decisión | Estado | Bloquea |
|---|---|---|---|
| D17 | Licencia y distribución | Cómo se activa sin servidor, cómo se actualiza y si se firma el instalador (tiene costo; sin firma, Windows advierte) | Venta, no el MVP |
| D18 | Datos de salud | La Ley 8968 (art. 9) prohíbe tratarlos salvo excepciones, y el consentimiento no está entre ellas. Hace falta criterio de un abogado | Progreso del cliente y cualquier dato de salud |

## 3. Flujos principales

| Flujo | Paso a paso | Si falta un dato | Si falla | Si se repite |
|---|---|---|---|---|
| **Registrar y seguir un contacto** | Crea el contacto con origen y próximo seguimiento; lo mueve de etapa | Sin nombre no se guarda. Sin teléfono se guarda, pero sin WhatsApp | No se guarda nada a medias; mensaje claro | Si el teléfono ya existe, avisa antes de crear otro |
| **Convertir a cliente** | Asigna plan, crea membresía, cambia de etapa (D8) | Sin plan o sin fecha de inicio no continúa | Las tres acciones se guardan juntas o ninguna | No crea otra membresía activa igual; avisa |
| **Generar cobros** | Al abrir, revisa membresías activas y crea los cobros que falten (D2, D4, D5) | Una membresía con datos incompletos se omite y se avisa | Se deshace la operación y se reintenta al abrir | Un solo cobro por membresía y periodo, garantizado por la base de datos |
| **Registrar un pago** | Elige el cobro, anota la fecha de pago; queda pagado | Sin fecha no se guarda | El cobro sigue como estaba | Un cobro pagado no se paga otra vez; se anula si hubo error (D11) |
| **Recordar por WhatsApp** | Abre WhatsApp con el mensaje escrito; el coach lo envía (D14) | Sin teléfono válido el botón se desactiva y dice por qué | Sin internet o sin WhatsApp, avisa y no cambia ningún dato | Abrirlo otra vez no cambia ningún dato. La app no sabe si se envió |
| **Ver el dashboard** | Lee contactos, cobros y pagos y muestra los cinco datos (D13) | Sin datos muestra estado vacío, no un error | Mensaje claro; no muestra montos a medias | Solo lee, no cambia nada |
| **Respaldar y restaurar** | Copia automática (D1); para restaurar, elige una copia y confirma | Sin carpeta elegida, lo recuerda al abrir | Avisa de forma visible; la copia anterior se conserva | Cada copia tiene fecha y no pisa otra. Antes de restaurar, copia los datos actuales |

## 4. Entorno de trabajo

- **Repositorio:** se crea en la etapa 3 (paso cero), en GitHub y con `main` protegida.
- **Cómo ejecutarlo:** un comando para correr, uno para probar y uno para lint. Se definen en la etapa 3 y van en el CLAUDE.md.
- **Sistema:** Windows.
- **Datos de prueba:** un conjunto ficticio y repetible, con nombres y teléfonos inventados. Incluye un lead en cada etapa, cobros en cada estado, una membresía que inicia el día 31 y varios meses sin abrir la app.
- **Separación:** la base de desarrollo vive en una carpeta distinta de la que usa la app instalada.

## 5. Mapa técnico

Vive en el CLAUDE.md, como pide el manual, y se completa en la etapa 3 con rutas y comandos de prueba. Por ahora:

- **Módulos:** contactos y pipeline, planes y membresías, cobros y pagos, dashboard, respaldo.
- **Integraciones:** solo el enlace de WhatsApp con texto prellenado. No usa API ni claves, y no adjunta archivos.
- **Stack decidido:** Electron, electron-vite, React, TypeScript estricto y better-sqlite3. Se desvía del stack por defecto y se justifica con un ADR en la etapa 2.

## 6. Integración y entrega

| Tema | Definición |
|---|---|
| Comprobaciones antes de integrar | Typecheck, lint, pruebas de los flujos críticos y build, en cada PR |
| Evidencia antes de entregar | Pruebas de los flujos críticos con datos de ejemplo, y tres casos: normal, dato inválido y fallo externo (sin internet, sin WhatsApp, archivo bloqueado o disco lleno). Permisos por rol: no aplica, hay un solo usuario |
| Revisión humana obligatoria | Cobros, pagos, reglas de negocio, migraciones, respaldo y restauración. Quien aprueba debe poder explicarlo |
| Verificador independiente | En lo que toca dinero o datos |
| Cómo se vuelve atrás | Se guarda el instalador anterior y la app copia la base antes de cada migración. Volver es reinstalar la versión anterior y restaurar esa copia; lo registrado después se pierde |
| Alertas de errores | Registro local sin datos personales, porque la app funciona sin internet (recomendada en el manual) |
| No aplica | Límite de gasto en API, firma de webhooks, cuentas a nombre del cliente y flujos de n8n |

## 7. Datos y seguridad

| Tema | Definición |
|---|---|
| Datos reales que toca | Nombres, teléfonos, historial comercial, planes, cobros y pagos. Los datos de salud llegan con las fases futuras |
| Datos de salud en el MVP | Ningún campo los pide. Si hay notas libres, la pantalla advierte que no se escriban ahí |
| Producción | Es la computadora de cada coach. Ni Master Solution ni los agentes tienen acceso |
| Soporte | Un archivo de un coach contiene datos reales: no se entrega a un agente ni se usa como dato de prueba |
| Datos para agentes | Solo el conjunto ficticio de la sección 4 |
| Validación | En el proceso principal de Electron, que hace el papel del servidor; nunca solo en la interfaz. Consultas parametrizadas |
| Respaldos | Contienen los mismos datos personales; se protegen igual que el archivo original (D15) |
| Ley 8968 | Pedir solo los datos necesarios, informar y obtener consentimiento por escrito, y poder consultar, corregir y borrar los datos de una persona. Falta confirmar con un abogado las obligaciones del coach y de Master Solution, y cómo borrar sin perder el registro de pagos |
