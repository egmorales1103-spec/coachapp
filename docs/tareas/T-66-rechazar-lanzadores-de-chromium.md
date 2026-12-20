# Ficha de tarea — T-66: rechazar los parámetros de Chromium que lanzan programas ajenos

Estado: **propuesta, pendiente de aprobación de Gabriel** · CRM: CD-T-66 en `docs/plan_crm.json` · Cierre · Tamaño S · Verificador: **sí** · Revisión humana: **sí** (protección de datos) · Depende de: T-65

Nace del hallazgo H1 del verificador de T-65 (20 dic 2026). Gabriel decidió hacerlo como tarea aparte. No crea migraciones ni agrega dependencias.

## Objetivo

La app 0.1.1 ya se cierra ante `--remote-debugging-port` y `--remote-debugging-pipe`. Pero si la abren con `--no-sandbox --gpu-launcher=<programa>`, arranca normal y ejecuta ese programa como un proceso propio, en el lugar del que dibuja la pantalla. Pasa igual en 0.1.0. Con esta tarea, la app empaquetada también se cierra ante esos parámetros.

**Qué no resuelve:** un programa que puede lanzar la app con parámetros ya puede ejecutar código con el mismo usuario. Esto quita una forma de meterse dentro de CoachDesk y ver su pantalla. No protege de un virus (ADR 0002).

## Punto de entrada

- `src/main/security/debug-launch.ts`: la lista `DEBUGGING_SWITCHES` y la función `isDebuggingLaunch`.
- `tests/packaged-hardening.test.ts`: la tabla de parámetros.

## Alcance

Entra, en la app empaquetada:

| Parámetro | Qué hace hoy en 0.1.1 |
|---|---|
| `--gpu-launcher` | Con `--no-sandbox`, ejecuta el programa indicado. Sin `--no-sandbox`, la app se cierra sola |
| `--renderer-cmd-prefix` | La app se cierra sin ejecutar nada |
| `--utility-cmd-prefix` | La app se cierra sin ejecutar nada |
| `--browser-subprocess-path` | La app se cierra sin ejecutar nada |
| `--no-sandbox` | Apaga el sandbox de la interfaz, la GPU y el utility; la app abre igual (H2) |

Los tres que hoy no ejecutan nada entran igual: son la misma clase de parámetro, y una versión nueva de Electron podría cambiar cómo los trata.

No entra:
- `--js-flags`, `--load-extension` y `--disable-web-security`: el verificador no encontró cómo aprovecharlos (H3).
- Reemplazar archivos en la carpeta de instalación (H4): lo cierra la firma (D17).
- El diálogo en inglés con rutas cuando `AppData\Roaming` está dañado (H5): ya pasaba en 0.1.0.
- `npm run dev`: sigue igual.

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- `contextIsolation` y `sandbox` siguen activos.

Caso normal
- La app instalada abre, desbloquea y muestra los datos como antes.
- Lo que ya rechaza T-65 se sigue rechazando igual.

Dato inválido o faltante
- Con cada parámetro de la tabla, en las mismas formas que acepta T-65 (`--`, `-` o `/`, con `=valor` o con espacio, y con cualquier combinación de mayúsculas): la app se cierra sin abrir ventana ni datos y sin ejecutar el programa indicado.
- Un parámetro inofensivo, o una ruta que contenga el texto `gpu-launcher`, no impide abrir.

Servicio externo caído
- El cierre deja una línea en `errores.log` sin la línea de comandos ni rutas. Si no se puede escribir, se cierra igual.

## Verificación

- `npm run verificar` con la salida real.
- Pruebas de la función con la tabla de parámetros nueva.
- Verificador independiente con el paquete real: repetir H1 con un programa inofensivo y comprobar que no se ejecuta.

## Entrega

- Rama `feat/rechazar-lanzadores-de-chromium`, PR chico.
- Sin instalador propio (decisión 3).
- Al cerrar: T-66 en el plan y el CRM, y una línea en el ADR 0002.

## Decisiones de diseño (pendientes de aprobación)

1. **Rechazar también `--no-sandbox`.** Recomendado: **sí**. Un coach no lo usa, y sin él `--gpu-launcher` deja de funcionar. Alternativa: no rechazarlo y rechazar solo los lanzadores. Ayudaría si algún día el sandbox no anda en una computadora, pero entonces habría que diagnosticarlo con `errores.log` igual.
2. **Qué problema anotar en el registro.** Recomendado: **el mismo `debugging-switch` de T-65**. Para soporte, la respuesta es la misma: alguien abrió la app con parámetros que no debe. Alternativa: un problema nuevo, `unsafe-switch`, que distingue los dos casos.
3. **Cuándo generar un instalador.** Recomendado: **con el próximo candidato**, junto con T-59, T-62, T-63 y T-64. T-50 sigue partiendo de 0.1.1, así no cambian sus números de versión. Alternativa: generar 0.1.2 ahora, antes de T-50, y correr sus versiones de ensayo un número.

## Riesgos

- **Un programa legítimo que agregue `--no-sandbox`** haría que la app no abra, sin aviso. Algunas guías lo recomiendan para computadoras virtuales. Queda la línea en `errores.log`.
- **Cerrar `--gpu-launcher` deja intactos otros lanzadores** que Chromium pueda agregar. Cuando se actualice Electron, conviene repetir H1.

## Preguntas para Gabriel

1. ¿Aprobás las 3 decisiones recomendadas?
2. ¿La hacemos antes de T-50, o después, junto con el próximo candidato?
