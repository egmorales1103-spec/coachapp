# T-52 — Recorrido en la app instalada (candidato 0.1.2)

## Instalador

| Dato | Valor |
|---|---|
| Archivo | `C:\dev\coachapp-instaladores\0.1.2\CoachDesk Setup 0.1.2.exe` (fuera del repo) |
| Commit | `c2992b9` (árbol `3a2eb87`), rama `main` |
| SHA-256 | `14ab69f71464d834920a28bf55a14aa8c04f21838a7a2b85053f8563e1a6658b` |
| Tamaño | 122 622 335 bytes |
| Fecha de la prueba | 23 dic 2026 |
| Computadora | La de desarrollo (Windows 11 Home 10.0.26300). **Hereda la advertencia de T-49: no se probó en computadora limpia ni sin internet.** |
| `npm run verificar` en ese commit | 2968/2968 pruebas, typecheck y build correctos |

Junta sobre 0.1.1: T-58 (arrastrar tarjetas), T-59 (nombre con marcas invisibles), T-62 (fecha fuera de rango), T-63 (unificar lectura de hoy), T-64 (ancho de Cobros) y T-66 (rechazar lanzadores de Chromium).

## Cómo se corrió

No con instalador de verdad (no se ejecutó el asistente NSIS), sino con el contenido ya empaquetado que genera `npm run instalador` (`dist\win-unpacked\CoachDesk.exe`), que es el mismo binario con los mismos fusibles que entrega el `.exe` de NSIS (ver T-65). Perfil de Windows redirigido a una carpeta temporal con `USERPROFILE`, lanzado con `--force-renderer-accessibility`, igual que T-65. La app quedó aislada en `coachapp` (producción, cifrada), nunca tocó `%APPDATA%\coachapp` real. Carpeta de prueba borrada al cerrar.

La interfaz se manejó con Automatización de UI de Windows (UI Automation vía PowerShell: `AutomationElement`, clic real de mouse con `SetForegroundWindow` + `SetCursorPos`/`mouse_event`, y `SendKeys` para escribir). No se usó Playwright ni devtools: la app empaquetada los bloquea a propósito (T-65/T-66), que es justamente lo que debía pasar.

**Dato que no se repitió:** durante la limpieza se borró la carpeta de prueba completa, sin revisar antes si `errores.log` tenía líneas. No se encontraron fallas durante el recorrido, así que no se esperaba ninguna, pero queda sin confirmar con la lectura real del archivo.

## Resultado por criterio

| # | Criterio | Resultado |
|---|---|---|
| 1 | Un lead recorre el pipeline hasta cliente, con plan y membresía, sin volver a escribir sus datos | **Pasa.** Contacto creado a mano (Lead) → movido a Contactado → convertido a Cliente con un plan nuevo, en la misma pantalla, sin volver a escribir nombre ni teléfono. Se generó 1 cobro automáticamente al convertir |
| 2 | Abrir la app dos veces el mismo día no duplica cobros | **No se probó.** Requiere cerrar y volver a abrir el mismo perfil comparando conteos; no se hizo en esta pasada. Cambiar el reloj de Windows (adelante/atrás) tampoco se probó — es la parte que Gabriel decidió dejar para después |
| 3 | Los montos del dashboard coinciden con los cobros y pagos registrados | **Pasa.** Tras pagar el único cobro (₡10 000), Inicio mostró «Ingresos de diciembre ₡10 000 · 1 pago», «Por cobrar ₡0 · 0 cobros» y «Vencido ₡0 · 0 cobros», igual que la pantalla de Cobros (0 por cobrar) |
| 4 | Borrado el archivo de datos, se restaura un respaldo y todo vuelve | **No se probó.** No se llegó a elegir carpeta de respaldo ni a restaurar en esta pasada (ver «Lo que falta» abajo) |

## Resultado por flujo

| # | Flujo | Caso normal | Dato inválido o faltante | Falla externa |
|---|---|---|---|---|
| 1 | Registrar y seguir un contacto | **Pasa** (alta con nombre y teléfono) | **Pasa**: nombre vacío → «Escribí el nombre del contacto.», no guarda. Teléfono repetido → «Ya hay otro contacto con este teléfono. Confirmá si querés guardarlo igual.», con botón «Guardar igual» (no se confirmó, para no crear el duplicado) | No se probó (archivo bloqueado, sin internet) |
| 2 | Convertir a cliente | **Pasa**: combo de plan + fecha de inicio (día de hoy) → vista previa «Se creará 1 cobro» → «Convertir y crear 1 cobro» → etapa pasa a Cliente con el aviso «Ahora es cliente.» | No se probó (sin plan, sin fecha) | No se probó |
| 3 | Generar cobros | **Pasa**: el cobro de diciembre se generó solo, al convertir, con el monto correcto del plan (₡10 000) y fecha límite de hoy | No se probó (membresía incompleta) | No se probó |
| 4 | Registrar un pago | **Pasa**: fecha de pago venía con el día de hoy, «Registrar el pago» → «Pago registrado.», el cobro pasó a 0 pendientes | No se probó (sin fecha, cobro ya pagado) | No se probó |
| 5 | Recordar por WhatsApp | No se probó (el único cobro se pagó antes de probar el recordatorio; no quedó ningún cobro pendiente para repetir) | No se probó | No se probó |
| 6 | Ver el dashboard | **Pasa** (ver criterio 3) | No se probó (estado vacío sin contactos sí se vio al abrir por primera vez: «Todavía no hay contactos») | No se probó |
| 7 | Respaldar y restaurar | **Parcial**: se vio el aviso correcto («Tus datos todavía no tienen copia de respaldo. Elegí una carpeta...») en Inicio y en Cobros, con su botón «Elegir carpeta» | No se probó | No se probó |

## Las cuatro fallas externas de la ficha

| Falla | Resultado |
|---|---|
| Sin internet | **No se probó.** Gabriel lo hace aparte (decisión de la sesión) |
| Sin WhatsApp | No se probó (no se llegó a un cobro pendiente con botón de recordatorio activo) |
| Archivo bloqueado | No se probó en esta pasada |
| Disco lleno | **No se probó.** Gabriel lo hace aparte (decisión de la sesión), con una USB chica |

## Capturas

- `t52-pago-panel.png` (en el scratchpad de la sesión): tabla de Cobros con el cobro de Ana Prueba T52 (ficticia) y el panel «Registrar el pago» con la fecha de hoy.
- `t52-password-screen2.png`: pantalla «Creá tu contraseña» con ambos campos llenos (contraseña de prueba, ficticia, nunca reusada).

## Límites conocidos sin tarea (de esta pasada)

- El ancho mínimo de ventana de T-64 no se midió explícitamente en esta pasada (la ventana se usó a su tamaño por defecto, que entró cómodo).
- Dos botones de la tabla de Cobros (`Registrar pago: <nombre>, <mes>`) no exponen `InvokePattern` en UI Automation; hubo que localizarlos por su cuadro y hacer clic real de mouse en vez de invocarlos por accesibilidad. No afecta a un coach usando mouse o táctil; si alguna vez se navega esa tabla solo con teclado, conviene revisarlo aparte.
- `errores.log` no se leyó al final de la pasada (carpeta de prueba borrada antes de revisarlo).

## Qué falta para cerrar T-52 del todo

Decisión de la sesión (23 dic 2026): el reloj de Windows (criterio 2, parte de reloj atrasado/adelantado), desconectar la red (sin internet) y disco lleno quedan para que Gabriel los haga con la máquina en pausa, porque son acciones que afectan toda la computadora mientras otras herramientas siguen usándola. Además, restaurar un respaldo (criterio 4) no se llegó a probar en esta pasada.

**No se cierra T-52 todavía.** Falta: criterio 2 completo, criterio 4, flujo 5 (con un cobro pendiente), flujo 7 completo (elegir carpeta, respaldar y restaurar), y las cuatro fallas externas.

## Verificación

Sin verificador independiente en esta pasada (no alcanzó el tiempo de la sesión). La ficha pide un verificador independiente para T-52; queda pendiente antes de poder cerrarla, además de lo de arriba.
