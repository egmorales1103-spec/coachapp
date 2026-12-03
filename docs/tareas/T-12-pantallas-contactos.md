# Ficha de tarea — T-12: pantallas de contactos (lista, detalle, alta, edición y búsqueda)

Estado: **aprobada (2 dic 2026): advertencia de salud a T-15, `SelectField` nativo, navegación con estado de React, alta arriba de la lista, teléfonos internacionales como se guardaron, cancelar descarta, validar al guardar, búsqueda en T-12c** · CRM: CD-T-12 en `docs/plan_crm.json` (*suposición: CDESK-29 en el tablero, por el orden de T-11 a T-14; sin confirmar*) · Entrega 1 · Tamaño M (tres PR) · Verificador independiente: **no** (solo usa canales ya verificados en T-11) · Revisión humana: **sí** (aprobación visual del PM)

## Objetivo

Que el coach pueda, desde la interfaz, **crear un contacto con nombre, teléfono y origen**, **ver la lista**, **buscar** a una persona por nombre o teléfono, **abrir su detalle** y **editar** sus datos, con el aviso de teléfono repetido y la opción de «guardar igual» (ficha, flujo «Registrar y seguir un contacto»; D22). Hoy los canales de T-11 ya aceptan todo eso, pero la pantalla manda solo el nombre (apunte de T-56, punto 6).

## Depende de

- T-11 integrada (#16 y #20): canales `contacts:create`, `contacts:update`, `contacts:get` y `contacts:list`, `isDuplicatePhoneError` y `normalizePhone`.
- T-56 integrada (#15, #17, #18 y #19): componentes base y tokens.
- Guía visual aprobada (`docs/diseno.md`) y maqueta (`docs/diseno/maqueta-contactos.html`).
- **No necesita canales nuevos**, tampoco para la búsqueda (decisión 8). No toca `src/shared/ipc.ts`, `src/main/` ni `src/preload/`, así que puede ir en paralelo con T-13 o T-14 sin choques en el contrato.
- Decisiones aprobadas por Gabriel el 2 dic 2026 (sección final).
- Le siguen T-15 (pipeline: mover etapas, seguimientos y la advertencia de salud junto a la nota) y T-20 (conversión, con los cobros de la persona).

## Punto de entrada

- `src/renderer/src/contacts/ContactsScreen.tsx` (de T-09 y T-56b): hoy tiene la lista y el alta solo con nombre.
- `src/renderer/src/contacts/contacts-view.ts`: textos y funciones puras de la pantalla. Lo nuevo de lógica va aquí (o en un archivo hermano, como `contact-search.ts`) para poder probarlo sin librería de pruebas de interfaz (T-09, decisión 1).
- `src/renderer/src/components/`: componentes base. `SelectField` es nuevo y primero se agrega a `docs/diseno.md`.
- Pruebas: `tests/contacts-view.test.ts` (ya existe) y `tests/contact-search.test.ts` (nueva, en T-12c).

## División

| PR | Rama | Contenido |
|---|---|---|
| T-12a | `feat/pantallas-contactos-alta` | `SelectField` y su párrafo en la guía, funciones puras nuevas en `contacts-view.ts` con sus pruebas, alta con nombre, teléfono y origen, aviso de duplicado con «Guardar igual», y teléfono debajo del nombre en la lista |
| T-12b | `feat/pantallas-contactos-detalle` | Detalle de un contacto, navegación entre lista y detalle, edición con el mismo formulario del alta y aviso de duplicado al editar |
| T-12c | `feat/pantallas-contactos-busqueda` | Función pura de búsqueda con sus pruebas, buscador en la cabecera de la lista, conteo filtrado y estado «sin resultados» |

Cada parte sale de main después de integrar la anterior. Estimado: unas 300 líneas T-12a y T-12b, y unas 200 T-12c. *Suposición:* si T-12a supera las 400 líneas, `SelectField` y su entrada en la guía salen como un PR previo.

## Alcance

Entra en T-12a:
- **Alta** arriba de la lista, como en la maqueta, con tres campos en línea: nombre (obligatorio), teléfono (opcional) y origen (opcional, de `CONTACT_ORIGINS`, con una opción «Sin origen»). Enter sigue guardando y, al guardar, el formulario se limpia, la pantalla se queda en la lista y el foco vuelve al nombre (decisión 4).
- **`SelectField`**: un `<select>` nativo con la misma estructura que `TextField` (etiqueta visible, ayuda, error con `aria-invalid` y `aria-describedby`, foco con el anillo del acento). Antes, un párrafo nuevo en `docs/diseno.md`, sección 6 (decisión 2). Sin librería.
- **Etiquetas de origen** en español en `contacts-view.ts`, con un `Record<ContactOrigin, string>` para que TypeScript avise si la lista cambia: Instagram, Facebook, TikTok, WhatsApp, Referido, Gimnasio, Otro.
- **Ayuda del teléfono:** «8 dígitos para Costa Rica, o + y el código de país.» *Suposición: texto para revisar en el PR.*
- **Errores por campo:** una función pura que, según el código del error (`name-…`, `phone-…`, `origin-…`), dice en qué campo mostrarlo. Los errores sin campo (`contact-save-failed` y otros) van en un `Notice` de error arriba del formulario. Lo escrito no se borra. La validación ocurre solo al guardar; el mensaje es el del canal (decisión 7).
- **Aviso de teléfono repetido:** si la respuesta cumple `isDuplicatePhoneError`, se muestra un `Notice` de aviso con el mensaje del canal y un botón «Guardar igual» que reenvía los mismos datos con `confirmDuplicate: true`. Si el coach cambia el teléfono, el aviso desaparece y no se confirma nada por adelantado.
- **Lista:** el teléfono aparece debajo del nombre como dato de apoyo (guía, sección 6, «Tabla»). `+506` y 8 dígitos se muestran como `8834 1201`; los demás, tal como se guardaron, por ejemplo `+13055550142` (decisión 5). Sin teléfono, no se muestra nada debajo.

Entra en T-12b:
- **Navegación sin dependencias nuevas:** la pantalla de contactos alterna entre lista y detalle con estado de React (`{ view: 'list' } | { view: 'detail', id }`), sin `react-router` (decisión 3). En la lista, el nombre es un botón accesible con teclado que abre el detalle.
- **Detalle** en un componente propio (`ContactDetail.tsx`), que se carga con `contacts:get`: nombre como título, etapa actual con `Tag` (**solo lectura**), teléfono formateado, origen y fecha de alta (`created_on`) con el formato de la guía («1 dic 2026»). Sin teléfono, dice «Sin teléfono: no se podrán enviar recordatorios por WhatsApp» (ficha, flujo «Registrar y seguir»). Sin origen, «Sin origen». Botón «Volver a contactos».
- **Edición** en el mismo detalle con el formulario del alta, precargado. «Guardar» llama a `contacts:update` con **los tres campos siempre** (si se omite el teléfono, el canal lo guarda vacío). «Cancelar» y «Volver» descartan los cambios sin preguntar (decisión 6). Mismo manejo de errores por campo y mismo aviso de duplicado con «Guardar igual».
- Al guardar la edición, el detalle muestra los datos que devolvió el canal y, al volver, la lista los refleja.
- **Contacto no encontrado** (`contact-not-found`) o identificador inválido: `Notice` de error con «Volver a contactos».
- Botones sin íconos nuevos: solo los de la guía, sección 7 (o sin ícono).

Entra en T-12c (decisión 8):
- **Dónde se filtra:** en el renderer, sobre la lista que ya devuelve `contacts:list`, con una función pura `matchesContactSearch(contact, query)` (o `filterContacts`). Sin canal nuevo y sin SQL nuevo.
- **Buscador** en la cabecera de la lista, como en la maqueta: campo en forma de píldora (`superficie-2`, guía, secciones 3 y 5) con etiqueta accesible «Buscar por nombre o teléfono», ícono `search` (ya está en la lista de la guía, sección 7; se copia de `lucide-static` 1.85.0 como los demás) y un largo máximo de 100 caracteres.
- **Regla de coincidencia por nombre:** sin distinguir mayúsculas ni tildes, y sin los espacios de los bordes. Se compara el texto normalizado (descomposición Unicode sin marcas diacríticas y minúsculas `es-CR`) y basta con que el nombre **contenga** lo buscado. «ñ» se trata como «n»: «munoz» encuentra «Muñoz» y «pena» encuentra «Peña» (decisión 10).
- **Regla de coincidencia por teléfono:** si lo buscado tiene solo caracteres de teléfono (dígitos, espacios, guiones, paréntesis, puntos y un `+` al inicio) y al menos un dígito, se quitan los separadores y el `+`, y coincide si esos dígitos están **dentro** de los dígitos del teléfono guardado. Así `8834 1201`, `88341201`, `+506 8834 1201`, `50688341201` y `1201` encuentran `+50688341201`.
- Un contacto aparece si coincide por nombre **o** por teléfono. Búsqueda vacía o solo de espacios: la lista completa.
- **Conteo:** con búsqueda activa, «3 de 7 contactos». **Sin resultados:** `EmptyState` con «Ningún contacto coincide con la búsqueda» y un botón «Limpiar búsqueda». *Suposición:* el texto buscado no se repite en el mensaje, para no mostrar un teléfono en pantalla dos veces.
- El filtro se aplica mientras se escribe, sin botón. La búsqueda se conserva al abrir un detalle y volver (vive en el estado de `ContactsScreen`). *Suposición.*
- Después de crear un contacto con una búsqueda activa, la búsqueda se limpia para que el contacto nuevo se vea. *Suposición.*

No entra:
- **Mover de etapa** y **seguimientos**: T-15 (con los canales de T-13 y T-14). En el detalle la etapa solo se lee. Columnas «Próximo seguimiento» y «Cobro del mes» de la maqueta: llegan con T-15 y T-28.
- **Advertencia de datos de salud:** pasa a T-15, junto a la nota del seguimiento (decisión 1). El contacto no tiene notas (T-10, decisión 3).
- **Historial de etapas** en el detalle: no hay canal que lo lea (T-11 y T-13 no lo incluyen). Ver pregunta 1 al final.
- **Filtrar por etapa u origen** y ordenar la lista. *Suposición: no lo pidió Gabriel.*
- Buscar desde la base con SQL (`LIKE`): solo si se cumple la señal del riesgo de volumen.
- Convertir a cliente (T-19 y T-20), botón de WhatsApp (T-33), borrar contactos (T-48, D32).
- Barra lateral y navegación general de la app: llegan cuando haya otra sección (T-56, decisión 5).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.** Ni `//`, ni `/* */`, ni JSDoc, en los archivos nuevos ni en las líneas que se toquen. La intención se explica con nombres claros, con las pruebas y en el resumen del PR. Los comentarios que ya existen en el repo no se borran en esta tarea.
- El diff no toca `src/shared/ipc.ts`, `src/main/` ni `src/preload/`. Ningún color fuera de `tokens.css` (la prueba de colores de T-56a sigue en verde).
- Ningún campo, ayuda ni ejemplo pide o sugiere datos de salud (lesiones, peso, condiciones). Los ejemplos, pruebas y capturas usan solo datos ficticios.

### T-12a y T-12b: alta, lista, detalle y edición

Caso normal
- Crear «Ana Pérez» con `8834-1201` y origen Instagram: aparece en la lista con `8834 1201` debajo y etapa «Lead».
- Crear solo con nombre sigue funcionando igual que en T-09 (Enter guarda, el formulario se limpia, el foco vuelve al nombre).
- Abrir el detalle desde la lista, con mouse y con teclado: muestra nombre, etapa en solo lectura, teléfono, origen y fecha de alta. La fecha es la del día local en que se creó, no la del día anterior.
- Editar nombre, teléfono y origen: el detalle y la lista muestran los datos nuevos; la etapa y la fecha de alta no cambian.
- Borrar el teléfono al editar: queda «Sin teléfono» con el aviso de WhatsApp. Elegir «Sin origen»: queda sin origen.
- Teléfono internacional `+1 305 555 0142`: se guarda y se muestra como `+13055550142`.
- «Cancelar» en la edición: el detalle vuelve a los datos guardados, sin preguntar.

Dato inválido o faltante
- Nombre vacío o de más de 100 caracteres: el error aparece debajo del campo nombre; teléfono y origen conservan lo escrito.
- Teléfono con letras o con 7 dígitos: el error aparece debajo del campo teléfono, con el mensaje del canal; nada se guarda.
- Teléfono repetido al crear o al editar: aparece el aviso con «Guardar igual»; nada se guarda hasta confirmar. Al confirmar, se guarda una sola vez. Al editar sin cambiar el teléfono propio, no hay aviso.
- Doble clic en «Guardar» o en «Guardar igual»: una sola llamada al canal (mismo mecanismo que T-09).
- Detalle de un contacto que no existe: aviso «No se encontró el contacto.» y botón para volver; ningún error sin manejar en la consola.
- Lista vacía: el estado vacío de T-56 sigue igual.

Servicio externo caído
- Base de solo lectura o disco lleno (en la base de desarrollo, con datos de prueba, el archivo marcado como solo lectura): al crear o editar aparece el mensaje de `contact-save-failed`, lo escrito se conserva y el detalle sigue mostrando los datos anteriores.
- Falla al cargar el detalle (`contact-load-failed`): `Notice` de error con «Reintentar» y «Volver a contactos».
- Si la llamada al proceso principal se rechaza (la promesa falla), la pantalla muestra un mensaje genérico y no queda en «Guardando…» ni en «Cargando…».
- Sin internet: todo funciona igual (no hay llamadas externas; la Política de Seguridad de Contenido de T-56a sigue sin bloqueos).

### T-12c: búsqueda

Caso normal
- «ana» encuentra «Ana Pérez»; «PEREZ» y «pérez» también.
- «jose» encuentra «José»; «josé» encuentra «Jose».
- `8834 1201`, `88341201`, `8834-1201`, `+506 8834 1201`, `+50688341201` y `50688341201` encuentran el contacto con `+50688341201`. `1201` también.
- `+1 305` encuentra el contacto con `+13055550142`.
- Con búsqueda activa, el conteo dice «N de M contactos»; al borrar la búsqueda vuelve la lista completa y el conteo normal.
- Abrir un detalle desde la lista filtrada y volver: la búsqueda sigue escrita y la lista sigue filtrada.

Dato inválido o faltante
- Búsqueda vacía o solo de espacios: lista completa, sin mensaje.
- Ninguna coincidencia: estado «Ningún contacto coincide con la búsqueda» con «Limpiar búsqueda», que deja el campo vacío y devuelve el foco al buscador.
- Contactos sin teléfono: no rompen la búsqueda por dígitos; solo pueden coincidir por nombre.
- Caracteres especiales o de regex (`(`, `*`, `\`, `%`): se buscan como texto, sin error.
- Texto mezclado («Ana 8834»): se busca como nombre y no coincide por teléfono. *Suposición.*
- Más de 100 caracteres: el campo no acepta más.

Servicio externo caído
- Si `contacts:list` falla, el buscador queda desactivado y se ve el `Notice` de error con «Reintentar» que ya existe; al recuperar la lista, la búsqueda escrita se aplica.
- Sin internet: igual que el caso normal (filtra en memoria).
- Con el conjunto de prueba de 5000 contactos ficticios (generado en la prueba, no en la base), filtrar tarda menos de 50 ms en la prueba automática. *Suposición: umbral para revisar.*

## Verificación

- `npm run verificar` con la salida real adjunta en cada PR.
- Pruebas automáticas en `tests/contacts-view.test.ts` de las funciones puras de T-12a y T-12b: etiquetas de origen completas, formato del teléfono (local, internacional, vacío), campo de cada código de error y formato de la fecha de alta (incluida una prueba con zona horaria distinta, como en T-16).
- Pruebas automáticas en `tests/contact-search.test.ts` con una tabla de búsquedas (cada caso de T-12c) y la prueba de tiempo con 5000 contactos ficticios.
- Prueba manual con `npm run dev` de cada criterio, con capturas en el PR (lista, alta con error, aviso de duplicado, detalle, edición, no encontrado, base de solo lectura, búsqueda con y sin resultados). Solo datos ficticios.
- Revisión visual de Gabriel con la app corriendo, comparando con la maqueta.
- Sin verificador independiente: la validación y el duplicado ya los verificó T-11, y la búsqueda solo lee. *Suposición:* si Gabriel quiere uno, que intente guardar dos veces con «Guardar igual», colar un origen fuera de la lista desde la interfaz y romper la búsqueda con Unicode raro.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- Tres PR de menos de 400 líneas cada uno (T-12a, T-12b y T-12c, ramas en la tabla de división).
- Antes del merge de cada PR, Gabriel le explica el cambio a Claude. Apunte con los conceptos nuevos: estado de navegación sin router, formulario controlado reutilizado para alta y edición, confirmación en dos pasos desde la interfaz, normalización Unicode para buscar sin tildes.

## Decisiones de diseño (aprobadas por Gabriel el 2 dic 2026)

1. **Advertencia de datos de salud (D18):** T-12 no muestra advertencia, porque el contacto no tiene notas (T-10, decisión 3; D22 «ningún dato más»). La advertencia pasa a T-15, junto al campo de la nota del seguimiento (D23). El texto de T-12 y de T-15 se actualizó en `docs/plan.md`.
2. **Selector de origen:** componente `SelectField` con `<select>` nativo y la misma estructura que `TextField`, sin librería. Primero se agrega un párrafo en `docs/diseno.md`, sección 6 (en T-12a).
3. **Navegación entre lista y detalle:** con estado de React dentro de la pantalla de contactos, sin `react-router`. La navegación general se decide cuando lleguen T-15 y la barra lateral.
4. **Alta:** en el formulario arriba de la lista, con teléfono y origen al lado del nombre; después de guardar, se queda en la lista.
5. **Teléfonos:** los `+506` se muestran como `8834 1201`; los demás, tal como se guardaron (`+13055550142`), sin agrupar por país.
6. **Cancelar con cambios sin guardar:** descarta sin preguntar.
7. **Validación del teléfono:** solo al guardar; se muestra el error del canal.
8. **Búsqueda por nombre o teléfono: entra en T-12** (pedido de Gabriel), como tercera parte (T-12c). Se filtra **en el renderer, sobre la lista ya cargada**, sin canal nuevo. Por qué:
   - `contacts:list` ya trae todos los contactos para mostrar la lista, así que buscar en memoria no agrega lecturas a la base.
   - Un coach maneja cientos de contactos, no cientos de miles (*suposición*); filtrar unos miles de nombres en memoria es instantáneo.
   - Sin canal nuevo no se toca `ipc.ts`, así que no choca con T-13 ni con T-14, que se implementan en paralelo.
   - Quitar tildes es más simple y confiable en JavaScript (normalización Unicode) que en SQLite, que no compara sin tildes sin una extensión.
   - La regla de coincidencia queda en una función pura, fácil de probar con una tabla de casos.
9. **Clave del CRM:** queda como suposición (CDESK-29), sin cambiar.
10. **«ñ» en la búsqueda (2 dic 2026):** se trata como «n». El coach encuentra aunque escriba sin «ñ»; un resultado de más en una lista de cientos no molesta.
11. **Texto sin resultados (2 dic 2026):** «Probá con otra parte del nombre o del teléfono.»

## Riesgos

- **Fecha de alta corrida un día:** `new Date('2026-12-01')` se interpreta en UTC y en Costa Rica muestra «30 nov». Se formatea a partir de las partes de la fecha (`dateParts` de `src/shared/rules/date.ts`) y se prueba con otra zona horaria.
- **Editar borra el teléfono sin querer:** `contacts:update` guarda vacío si el teléfono no viene. El formulario de edición siempre manda los tres campos y hay un criterio que lo prueba.
- **Que la pantalla no use `isDuplicatePhoneError`** y el coach no pueda guardar un teléfono compartido (apunte de T-11, «qué podría romperse»).
- **Volumen de contactos para la búsqueda en memoria.** Señal temprana: la prueba de 5000 contactos pasa de 50 ms o el coach nota demora al escribir. Plan B: un canal `contacts:search` con consulta parametrizada en el proceso principal, como tarea aparte (toca `ipc.ts`, así que se coordina con T-13 y T-14).
- **Choque con T-15:** si T-15 pone «mover de etapa» en el detalle, toca el mismo archivo. Se mitiga dejando el detalle en `ContactDetail.tsx`, con la etapa en un solo lugar.

## Preguntas abiertas

1. ¿El historial de etapas se muestra en algún lado del MVP? Si sí, hace falta un canal de lectura (T-13 o T-15).
2. ¿La clave del tablero de T-12 es CDESK-29?
3. Detalles de la búsqueda marcados como *suposición* («ñ» como «n», búsqueda que se conserva al volver, se limpia al crear, texto mezclado solo por nombre, umbral de 50 ms): se confirman en la revisión de T-12c.
