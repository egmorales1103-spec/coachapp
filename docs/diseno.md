# Guía visual de CoachDesk

Estado: **aprobada por Gabriel Morales** (T-55, 2 dic 2026) · Maqueta: [`diseno/maqueta-contactos.html`](diseno/maqueta-contactos.html) (abre con doble clic, sin internet)

Esta guía es la fuente de verdad del estilo. T-56 la lleva a `tokens.css` y a los componentes base. Si una pantalla necesita algo que no está aquí, primero se agrega a la guía.

## 1. Idea

CoachDesk se ve como una app de Apple en **modo oscuro**: fondo casi negro, superficies grises en capas en lugar de líneas, letra limpia y **un solo color de acento, apagado**, que aparece solo donde el coach tiene que actuar.

Reglas que mantienen esa sensación (y evitan el aspecto de diseño hecho por IA):

- Un solo acento. El resto de la pantalla es gris. Los colores de estado solo aparecen en etiquetas y avisos.
- Las capas separan, no los bordes. Solo los campos de texto llevan borde, porque tienen que verse como campos.
- Sin degradados, brillos, sombras grandes ni efectos de vidrio en la interfaz. El único degradado vive en el ícono de la app.
- Sin emojis, sin títulos en mayúsculas espaciadas, sin texto de relleno. Los textos son reales, en español de Costa Rica (voseo: «Escribí», «Probá»).
- Densidad de herramienta de trabajo: se ve mucha información sin hacer scroll.

**Modo:** solo oscuro (decisión de Gabriel, 1 dic 2026). El modo claro queda como idea futura.

## 2. Referencias usadas

Gabriel entregó seis referencias el 1 dic 2026. Qué se tomó de cada una:

| Referencia | Qué se tomó | Qué no |
|---|---|---|
| Ícono «Mirror app» (vidrio sobre negro) | Negro profundo y borde con brillo sutil, solo en el ícono de la app | El vidrio en la interfaz |
| Ícono de flecha (metal satinado) | Metal satinado sobre caja negra y esquinas tipo Apple: base del ícono y de los radios | — |
| App de banca con acento lima | Un solo acento en el botón principal y la sección activa; montos con céntimos atenuados | El lima fuerte (se usa uno apagado) |
| Tracker de hábitos | Tarjetas con número grande y etiqueta corta, para el dashboard (tarea posterior) | El rojo saturado |
| App de banca negra | Superficies escalonadas sin bordes y buscador redondeado | Logos de marcas y la barra de colores |
| RedotPay | Filas con ícono en un cuadro, monto a la derecha y estado debajo | El fondo con degradado rojo |

De todas se descartó el diseño de celular: CoachDesk es de escritorio y lleva barra lateral.

## 3. Color

Nombres de uso. En código cada uno es una variable `--color-…` y ningún color se escribe a mano fuera de `tokens.css`.

| Nombre | Valor | Uso |
|---|---|---|
| `fondo` | `#0b0b0c` | Fondo de la ventana |
| `superficie-1` | `#161618` | Barra lateral, tarjetas, tabla |
| `superficie-2` | `#1f1f22` | Campos, fila al pasar el mouse, buscador |
| `superficie-3` | `#2a2a2e` | Sección activa, botón secundario, inicial del contacto |
| `superficie-4` | `#34343a` | Botón secundario al pasar el mouse |
| `borde-suave` | `#2c2c31` | Separador entre filas (decorativo) |
| `borde-campo` | `#76767f` | Borde de campos de texto |
| `texto` | `#f2f2f3` | Texto principal |
| `texto-2` | `#a3a3aa` | Texto secundario, etiquetas de campo |
| `texto-3` | `#8a8a92` | Datos de apoyo (teléfono, fechas), encabezados de tabla, ayuda |
| `texto-desactivado` | `#6b6b73` | Controles desactivados |
| `acento` | `#c3d686` | Botón principal, ícono de la sección activa, anillo de foco |
| `acento-hover` | `#d3e39d` | Botón principal al pasar el mouse |
| `sobre-acento` | `#0b0b0c` | Texto sobre el acento |
| `peligro` / `peligro-fondo` | `#ff8a80` / `#372627` | Errores, vencido, acciones que anulan |
| `aviso` / `aviso-fondo` | `#f2c46d` / `#352e24` | Avisos, seguimiento atrasado |
| `exito` / `exito-fondo` | `#86d6a0` / `#26312b` | Pagado, confirmaciones |
| `info` / `info-fondo` | `#9db8ff` / `#292d38` | Pendiente |
| `neutro-fondo` | `#2a2a2c` | Anulado, etiquetas de etapa |

El acento se puede cambiar en una sola variable si al verlo en la app no convence.

### Contraste

Calculado con la fórmula de luminancia relativa de WCAG 2.1. Texto normal pide 4.5:1 (AA). Bordes de campos y foco piden 3:1 (WCAG 1.4.11).

| Texto o elemento | Sobre | Contraste |
|---|---|---|
| Texto `#f2f2f3` | Fondo `#0b0b0c` | 17.6:1 |
| Texto `#f2f2f3` | Superficie 1 `#161618` | 16.2:1 |
| Texto `#f2f2f3` | Superficie 3 `#2a2a2e` | 12.8:1 |
| Texto `#f2f2f3` | Superficie 4 `#34343a` | 11.1:1 |
| Texto 2 `#a3a3aa` | Superficie 1 `#161618` | 7.2:1 |
| Texto 2 `#a3a3aa` | Superficie 3 `#2a2a2e` | 5.7:1 |
| Texto 3 `#8a8a92` | Superficie 1 `#161618` | 5.3:1 |
| Texto 3 `#8a8a92` | Superficie 2 `#1f1f22` | 4.8:1 |
| Sobre acento `#0b0b0c` | Acento `#c3d686` | 12.4:1 |
| Sobre acento `#0b0b0c` | Acento hover `#d3e39d` | 14.3:1 |
| Acento (ícono activo) `#c3d686` | Superficie 3 `#2a2a2e` | 9.0:1 |
| Peligro `#ff8a80` | Peligro fondo `#372627` | 6.3:1 |
| Peligro `#ff8a80` | Superficie 2 `#1f1f22` | 7.2:1 |
| Aviso `#f2c46d` | Superficie 1 `#161618` | 11.1:1 |
| Aviso `#f2c46d` | Aviso fondo `#352e24` | 8.2:1 |
| Éxito `#86d6a0` | Éxito fondo `#26312b` | 7.8:1 |
| Info `#9db8ff` | Info fondo `#292d38` | 7.0:1 |
| Texto 2 `#a3a3aa` | Neutro fondo `#2a2a2c` | 5.7:1 |
| Texto 2 `#a3a3aa` | Peligro fondo `#372627` | 5.7:1 |
| Texto 2 `#a3a3aa` | Aviso fondo `#352e24` | 5.3:1 |
| Texto 2 `#a3a3aa` | Éxito fondo `#26312b` | 5.4:1 |
| Borde de campo `#76767f` | Superficie 1 `#161618` | 4.0:1 |
| Borde de campo `#76767f` | Superficie 2 `#1f1f22` | 3.7:1 |
| Foco (acento) `#c3d686` | Fondo `#0b0b0c` | 12.4:1 |

Restricciones que salen de la tabla:

- `texto-3` no se usa sobre `superficie-3` (4.2:1, no cumple).
- `texto-desactivado` (3.1:1 sobre superficie 2) solo en controles desactivados, que WCAG exime.
- `borde-suave` es decorativo: nunca es el único límite de algo que se pueda tocar.

### Estados sin color

Cada estado tiene texto y un ícono propio, así que se entiende en escala de grises (sección 6 de la maqueta).

| Estado de cobro | Texto | Ícono (Lucide) | Color |
|---|---|---|---|
| Pendiente | «Pendiente» | `clock-3` | info |
| Vencido | «Vencido» | `circle-alert` | peligro |
| Pagado | «Pagado» | `circle-check` | éxito |
| Anulado | «Anulado» | `circle-slash` | neutro |

Las etapas (Lead, Contactado, Negociando, Cliente, Ex cliente, Perdido) son etiquetas neutras con su nombre escrito. «Cliente» va con texto blanco en lugar de gris para destacar sin agregar un color. Un seguimiento atrasado se marca con la palabra «atrasado» junto a la fecha, en color aviso.

## 4. Tipografía

**Inter**, variable (pesos 100 a 900), empaquetada dentro de la app.

- Licencia: SIL Open Font License 1.1. Copyright 2016 The Inter Project Authors (github.com/rsms/inter).
- Origen: paquete npm `@fontsource-variable/inter` 5.3.0. Se copian solo `inter-latin-wght-normal.woff2` (48 KB) e `inter-latin-ext-wght-normal.woff2` (85 KB). El segundo trae el símbolo ₡. Junto a los archivos va el `LICENSE`.
- Respaldo si la fuente no carga: `"Segoe UI Variable", "Segoe UI", system-ui, sans-serif`.
- Se activan `cv11` y `ss01` (a de un piso y números más abiertos) para acercarla a la letra de Apple.

| Token | Tamaño | Peso | Uso |
|---|---|---|---|
| `texto-xs` | 13 px | 400 o 500 | Etiquetas, encabezados de tabla, ayudas, datos de apoyo |
| `texto-s` | 14 px | 400, 500 o 600 | Texto base de la app, botones, celdas |
| `texto-m` | 16 px | 600 | Marca, títulos de tarjeta |
| `texto-l` | 20 px | 600 | Títulos de sección, estado vacío |
| `texto-xl` | 28 px | 600 | Título de pantalla |
| `texto-monto` | 40 px | 600 | Cifra principal (dashboard, total) |

Títulos con `letter-spacing: -0.02em` e interlineado 1.1. Texto con interlineado 1.5. Montos, teléfonos y fechas en columnas usan `font-variant-numeric: tabular-nums`. Nada por debajo de 13 px.

## 5. Espaciado, radios y tamaños

Escala de 4 px: `esp-1` 4 · `esp-2` 8 · `esp-3` 12 · `esp-4` 16 · `esp-5` 24 · `esp-6` 32 · `esp-7` 48.

Radios: `radio-s` 6 (etiquetas) · `radio-m` 10 (botones, campos, avisos) · `radio-l` 14 (tarjetas, tabla, ventana) · `radio-xl` 22 (ícono pequeño). Buscador en forma de píldora (999 px).

Altura de controles: 36 px. Barra lateral: 232 px. Márgenes de la zona principal: 32 px.

Ventana: ancho mínimo 1000 px, alto mínimo 640 px (entra cómoda en una laptop de 1366 × 768). Abre en 1200 × 800. No se guarda tamaño ni posición entre aperturas.

## 6. Componentes base

Todos muestran el foco de teclado con un anillo de 2 px del acento separado 2 px del control (`--foco`). Nunca se quita el foco sin reemplazarlo.

**Botón**
- Principal: fondo acento, texto `sobre-acento`. Uno por pantalla como máximo.
- Secundario: fondo `superficie-3`, texto blanco; al pasar el mouse, `superficie-4`.
- Peligro: fondo `peligro-fondo`, texto peligro. Para anular o borrar. No se usa rojo sólido.
- Desactivado: fondo `superficie-2`, texto desactivado, cursor no permitido.
- Cargando: desactivado, ícono `loader-circle` que gira y texto en gerundio («Guardando…»). No acepta clics. El giro se apaga con `prefers-reduced-motion`.

**Campo de texto**
- Etiqueta arriba siempre visible (13 px, `texto-2`); el placeholder es solo un ejemplo («Ej.: Ana Pérez»), nunca la etiqueta.
- Normal: fondo `superficie-2`, borde `borde-campo`. Ayuda debajo en `texto-3`, enlazada con `aria-describedby`.
- Con error: borde peligro, `aria-invalid="true"`, mensaje debajo con ícono `circle-alert` y `role="alert"`. Lo escrito no se borra.
- Desactivado: texto desactivado y borde suave.

**Selector**
- Un `<select>` nativo, sin librería, con la misma estructura y los mismos estados que el campo de texto: etiqueta arriba siempre visible, ayuda o error debajo enlazados con `aria-describedby`, `aria-invalid="true"` con error y foco con el anillo del acento.
- Para listas cortas y cerradas (el origen de un contacto). Si el valor es opcional, la primera opción lo dice («Sin origen»); nunca queda una opción vacía sin texto.
- La flecha y la lista desplegada son las del sistema, que ya se manejan con el teclado y con lectores de pantalla.

**Tabla**
- Dentro de una tarjeta `superficie-1`. Encabezados de 13 px en `texto-3`, con `scope="col"`.
- Filas separadas por `borde-suave`; al pasar el mouse, `superficie-2`.
- La primera columna junta la inicial en un cuadro de 32 px, el nombre y el dato de apoyo debajo (estilo RedotPay).
- Montos alineados a la derecha, con el estado debajo.
- Una tabla que no entra en su tarjeta se desplaza horizontalmente; no se recorta. La zona desplazable es una región con nombre, alcanzable con teclado (T-64).

**Aviso** (error, aviso, éxito)
- Fondo del color de estado, ícono del color de estado, título en blanco y detalle en `texto-2`.
- Puede llevar un botón secundario a la derecha («Reintentar»).
- Los de error usan `role="alert"`. El texto se entiende sin el ícono.

**Estado vacío**
- Tarjeta centrada: ícono de 26 px en un cuadro de 56 px, título de 20 px y una frase que dice qué hacer.
- Contactos: «Todavía no hay contactos» / «Escribí un nombre arriba para empezar. Cada contacto nuevo entra como lead.»
- Puede llevar un botón secundario debajo de la frase. Búsqueda sin resultados: «Ningún contacto coincide con la búsqueda» / «Probá con otra parte del nombre o del teléfono.», con «Limpiar búsqueda».

**Etiqueta de estado y de etapa**: ver sección 3.

### Piezas de entrenamiento y espacio del cliente

**Barra lateral agrupada**
- Tres grupos: Inicio, «Negocio» y «Entrenamiento»; Respaldo queda al final. El nombre del grupo va en 13 px y `texto-3`, sin mayúsculas espaciadas.
- Queda fija al desplazarse. En ventanas de menos de 760 px de alto las filas bajan a 31 px para que todo entre a 640 px.
- «Actividad» solo aparece con el acceso de clientes encendido.
- Rutinas, Dietas y Cuerpo usan hasta 1480 px de ancho, porque trabajan con paneles lado a lado.

**Estado de sincronización**
- Al pie de la barra lateral: ícono, una frase y «Sincronizar ahora». Sin internet es un estado normal, en gris; solo un rechazo del servidor usa color.

**Avisos del servidor**
- «Accesos sin dueño»: aviso en Inicio con «Revisar» y lista en Actividad, con el nombre publicado y desde cuándo ingresó. Retirar abre un diálogo.
- Falta el nombre del coach: aviso con «Escribir tu nombre», que abre el dato ahí mismo.
- Pedido de borrado de datos: aviso en Inicio, en Actividad y en la ficha, con la fecha en que vence el plazo de cinco días hábiles (lunes a viernes, sin descontar feriados).
- Cambio de servidor en pausa: aviso en todas las secciones, porque nada se sincroniza hasta resolverlo.

**Lo que ve el cliente**
- La pantalla afirma algo del lado del cliente solo cuando se confirmó. Mientras tanto dice «Retiro pendiente», «Pendiente de subir» o «El código todavía no sirve», con la causa real: solo menciona la falta de internet cuando esa es la causa.
- Un ex cliente con acceso abierto conserva «Espacio del cliente» con «Revocar acceso»; no se retira solo.
- En los textos del coach no se dice «servidor»: se dice «internet» o «conexión».

**Campos de texto**
- Los tabuladores se cambian por espacios al escribir o pegar. El máximo cuenta igual que la validación: un emoji es un carácter.

**Diálogo**
- `<dialog>` nativo, `superficie-1`, con el radio más grande. Escape cierra y el foco vuelve a donde estaba.
- Lo destructivo dice qué se borra y qué se conserva, con un botón que nombra la acción.

**Botón de ícono**
- 32 px, sin fondo hasta pasar el mouse. Siempre lleva `aria-label` y `title`.

**Interruptor**
- Etiqueta y explicación a la izquierda. El acento marca que está encendido; la explicación también cambia, para no depender del color.

**Selector de días**
- Siete botones con L K M J V S D, cada uno con `aria-pressed` y el nombre completo. Ninguno elegido significa «Sin día fijo» en rutinas y «Todos los días» en dietas, escrito al lado.

**Filas que se ordenan**
- Se arrastran desde el asa; los botones de subir y bajar hacen lo mismo con el teclado.
- Quitar no pide confirmación: abajo aparece la barra «Deshacer».

**Hora**
- Campo de texto en formato de 24 horas, igual en todos lados. Acepta «7», «730» o «7:30» y al salir escribe «07:30».

**Tira de 14 días**
- Una columna por día, en grises, y hoy en blanco. Cada día tiene su texto para lectores de pantalla («Ayer: 4 de 5 comidas marcadas»).

**Serie registrada**
- Una cápsula por serie. Menos repeticiones que las planeadas: color de aviso y flecha hacia abajo. Sin hacer: solo contorno y el texto «Sin hacer».

Para ver estas pantallas con datos ficticios: `npx vite --config e2e/coach/vite.config.ts` y abrir `http://127.0.0.1:5199`. Con `?escenario=` se elige `normal`, `sin-internet`, `error`, `apagado`, `vacio`, `sin-nombre`, `pide-borrado`, `sin-dueno`, `ex-cliente` o `cambio-servidor`. El recorrido automático es `npx playwright test -c e2e/coach/playwright.config.ts` y usa el Chrome instalado.

El recorrido con la app y el servidor reales, en carpetas temporales, es `npm run humo:plataforma`. Las piezas para armar otros recorridos están en `e2e/support/`.

## 7. Íconos

**Lucide** 1.85.0, trazo de 2 px, tamaño 16 px en botones, 18 px en navegación y avisos, 14 px en etiquetas.

- Licencia: ISC. Copyright (c) 2026 Lucide Icons and Contributors. Origen: paquete npm `lucide-static`.
- Se copian a la app solo los SVG que se usan, con el `LICENSE` al lado. No se agrega la librería completa.
- Usados en la maqueta: `users`, `layout-dashboard`, `kanban`, `wallet`, `calendar-check`, `hard-drive-download`, `search`, `plus`, `user-round-plus`, `circle-check`, `clock-3`, `circle-alert`, `circle-slash`, `triangle-alert`, `loader-circle`, `refresh-cw`.
- Agregados por las tareas: `tag` (sección «Planes», T-20a).
- Agregados por las pantallas de entrenamiento: `dumbbell`, `utensils`, `person-standing`, `activity`, `chevron-up`, `chevron-down`, `chevron-right`, `arrow-left`, `arrow-down`, `copy`, `trash-2`, `grip-vertical`, `archive`, `x`, `cloud-off`, `cloud-check`, `cloud-alert`, `cloud-upload`, `undo-2`, `check`, `pencil`, `user-round-check`.
- Un ícono nunca va solo: siempre lleva texto visible o `aria-label`.

## 8. Ícono de la app

Caja negra cuadrada con esquinas suaves (radio 30 sobre 120), borde blanco al 14 % como vidrio, una «C» de metal satinado (degradado gris claro) y un punto del acento. Es la única pieza con degradados. En la maqueta, sección 5. La versión final en `.ico` para el instalador es otra tarea.

## 9. Formato de montos y fechas

Texto de guía; la función que formatea es otra tarea.

- **Montos:** colones con `Intl.NumberFormat("es-CR", { style: "currency", currency: "CRC" })`: `₡25 567,40` (espacio de miles, coma decimal). Los céntimos van en `texto-3` para que la cifra se lea primero. El monto se guarda en céntimos (D12).
- **Fechas en listas:** `1 dic 2026` (`Intl.DateTimeFormat("es-CR", { dateStyle: "medium" })`). Hoy se escribe «Hoy».
- **Fechas en campos:** `01/12/2026`.
- **Teléfonos:** 8 dígitos en dos grupos (`8834 1201`); los internacionales con su código (`+1 305 555 0142`), según D22.

## 10. Fuera de esta guía

- Modo claro (idea futura).
- Dashboard, pipeline y cobros: usan estas piezas, pero su diseño llega con sus tareas.
- Animaciones más allá del giro de «cargando».
