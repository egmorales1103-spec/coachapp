# Ficha de tarea — T-65: cerrar el modo de depuración en la app instalada

Estado: **propuesta, pendiente de aprobación de Gabriel** · CRM: se crea CD-T-65 en `docs/plan_crm.json` al aprobar · Cierre · Tamaño S · Verificador: **sí** · Revisión humana: **sí** (protección de datos) · Depende de: T-49

Nace de la observación 3 de [la evidencia de T-49](../pruebas/T-49-instalador-candidato.md). No crea migraciones ni agrega dependencias: `electron-builder` 26.18.0 ya trae la opción `electronFuses`.

## Objetivo

Hoy la app instalada se puede lanzar en modo de depuración. Otro programa que corra con el mismo usuario de Windows puede abrirla así, esperar a que el coach escriba su contraseña y leer o cambiar los datos ya desbloqueados. También puede usar `CoachDesk.exe` como si fuera Node. Con esta tarea esas puertas quedan cerradas en la app instalada.

**Qué no resuelve:** la app se instala en la carpeta del usuario, así que un programa malicioso puede reemplazar archivos o capturar el teclado. Esto quita el camino fácil; no convierte la app en segura frente a un virus (ADR 0002).

## Punto de entrada

- `electron-builder.config.ts`: `electronFuses`.
- `src/main/index.ts`: revisar los parámetros de arranque antes de `app.whenReady()`, y la ventana en `createWindow`.
- Función pura nueva en `src/main/security/`, con pruebas en un archivo nuevo de `tests/`.

## Alcance

Entra:

| Puerta | Cómo se cierra |
|---|---|
| `ELECTRON_RUN_AS_NODE` | Fusible `runAsNode: false` |
| `NODE_OPTIONS` | Fusible `enableNodeOptionsEnvironmentVariable: false` |
| `--inspect`, `--inspect-brk` | Fusible `enableNodeCliInspectArguments: false` |
| `--remote-debugging-port`, `--remote-debugging-pipe` | No hay fusible: si la app está empaquetada y recibe uno, se cierra sin abrir ventana ni datos |
| Cambiar el código de `app.asar` o poner otro al lado | Fusibles `enableEmbeddedAsarIntegrityValidation: true` y `onlyLoadAppFromAsar: true` |
| `Ctrl+Shift+I` (herramientas de desarrollo) | `devTools: false` en la app empaquetada (decisión 2) |

No entra:
- `npm run dev` y `npm run dev:ficticio`: siguen igual.
- Firmar el instalador (D17).
- Detectar o bloquear otros programas, o proteger la memoria.
- El instalador que queda al desinstalar y los archivos sobrantes de `node-addon-api` (observaciones 1 y 2 de T-49).

## Criterios de aceptación

- **Regla del proyecto (30 nov 2026): el código no lleva comentarios.**
- `contextIsolation` y `sandbox` siguen activos.

Caso normal
- La app instalada abre, crea la contraseña, desbloquea, respalda y restaura como antes.
- Los datos creados con 0.1.0 se abren con el instalador nuevo.
- En desarrollo, las herramientas y el modo de depuración siguen funcionando.

Dato inválido o faltante
- Lanzada con `--remote-debugging-port=9333`, también escrito como `--remote-debugging-port 9333` o con otras mayúsculas: ningún puerto queda escuchando y los datos no se abren.
- Con `ELECTRON_RUN_AS_NODE=1`: abre la app normal; no ejecuta el script que se le pase.
- Con `--inspect` o `NODE_OPTIONS`: no hay inspector.
- Con un `app.asar` modificado o una carpeta `resources\app` agregada: no se ejecuta ese código.
- Un parámetro inofensivo no impide abrir.

Servicio externo caído
- Sin internet: se comporta igual.
- El cierre por un parámetro de depuración deja una línea en `errores.log` sin la línea de comandos ni rutas (decisión 3). Si no se puede escribir, se cierra igual.

## Verificación

- `npm run verificar` con la salida real.
- Pruebas de la función que decide, con una tabla de parámetros.
- Generar el instalador y leer los fusibles del `CoachDesk.exe` resultante.
- Verificador independiente con solo la ficha: intenta adjuntar un depurador o ejecutar código propio con el paquete instalado, y comprueba los puertos abiertos.
- Prueba manual de Gabriel: instalar encima de 0.1.0, entrar y ver sus datos.

## Entrega

- Rama `feat/cerrar-modo-de-depuracion`, PR de menos de 400 líneas.
- Versión 0.1.1 y **candidato nuevo** con su huella en `C:\dev\coachapp-instaladores\0.1.1\`, repitiendo las pruebas posibles de T-49. Hereda la misma advertencia: no probado en computadora limpia.
- Al cerrar: apunte (fusibles e integridad de `asar` son conceptos nuevos), T-65 en el plan y CRM, y una línea en el ADR 0002.

## Cambios en otras tareas

- **Cómo se prueba el paquete.** El arranque que se usó en T-42 y T-49 (agregar `resources\app` y correr el `.exe` como Node) dejará de funcionar. Para pruebas se genera aparte una versión con esos fusibles apagados, desde el mismo commit, que **nunca se entrega**. El instalador real se prueba a mano.
- **T-50** debe partir del candidato 0.1.1 en vez de 0.1.0, y sus instaladores de ensayo pasan a 0.1.2. Por eso conviene hacer T-65 **antes** de T-50.

## Decisiones de diseño (pendientes de aprobación)

1. **Incluir la integridad de `app.asar`.** Recomendado: **sí**. Sin ella, quien no puede depurar puede cambiar el código. Cuesta las pruebas con arranque propio (ver arriba). Alternativa: solo depuración; pruebas más fáciles, pero queda la otra puerta.
2. **Quitar las herramientas de desarrollo en la app instalada.** Recomendado: **sí**. El coach no las necesita y permiten que alguien le pida «pegá esto aquí». Para soporte existe `errores.log`.
3. **Qué hacer ante un parámetro de depuración.** Recomendado: **cerrar sin mensaje y registrarlo**. Un coach no lanza la app así. Alternativa: mostrar un aviso, que ayuda si algún programa legítimo lo agrega.
4. **No tocar los fusibles de cookies ni de `file://`.** Recomendado: **dejarlos**. La app no guarda cookies, y quitar privilegios a `file://` puede romper la carga de la interfaz; merece su propia prueba.

## Riesgos

- **Un fusible mal puesto deja la app sin abrir**, y las pruebas automáticas no lo ven porque no usan el paquete. Por eso se prueba el instalador real antes de integrar.
- **La integridad no cubre el binario de SQLite**, que va fuera de `app.asar`. Se anota como límite.
- **Antivirus o Windows** podrían reaccionar distinto a un ejecutable modificado por los fusibles, sin firma. Solo se ve en una computadora limpia.

## Preguntas para Gabriel

1. ¿Aprobás las 4 decisiones recomendadas?
2. ¿La hacemos antes de T-50?
