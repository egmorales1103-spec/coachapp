# Ficha de tarea — T-49: instalador candidato en una computadora limpia

Estado: **cerrada con advertencia el 2026-12-17 por decisión de Gabriel, sin cumplir la prueba en computadora limpia** ([evidencia](../pruebas/T-49-instalador-candidato.md)) · CRM: CD-T-49 en `docs/plan_crm.json` (se actualiza al aprobar) · Cierre · Tamaño S · Verificador: el plan dice **no**; pasa igual por el verificador, por el pedido de Gabriel del 3 dic 2026 · Depende de: T-47 y todas las tareas de las Entregas 0 a 3

Segunda de tres fichas en orden: [T-47](T-47-registro-local-de-errores.md) → **T-49** → [T-50](T-50-actualizacion-y-vuelta-atras.md).

Casi no lleva código: un PR sube la versión y otro guarda la evidencia. El trabajo es generar el instalador desde un commit conocido y probarlo **sin internet** donde nunca se desarrolló. No crea migraciones ni agrega dependencias.

## Objetivo

Saber que la app se instala, abre y guarda datos en la computadora de un coach, y no solo en la de Gabriel. El resultado es un instalador con versión propia, guardado junto a su huella y su commit, que T-50, T-51 y T-52 usan tal cual.

## Antes de empezar

Todo lo que se integre **después** del candidato obliga a generar otro y repetir pruebas. Según el plan, T-49 espera a todas las Entregas 0 a 3. Hoy quedan abiertas:

| Tarea | Qué es | Recomendación |
|---|---|---|
| T-45 | Pantallas de contraseña | Ya integrada (PR #105 y #107); falta marcarla y escribir su apunte |
| T-60 | Causa técnica de las fallas | La absorbe T-47 |
| T-59 | Nombre de contacto con solo marcas invisibles | Hacerla antes: guarda un dato inválido |
| T-64 | Acciones de Cobros cortadas o fuera de la tarjeta | Hacerla antes: se ve y estorba al cobrar |
| T-62, T-63 | Mensaje de fecha fuera de rango; unificar «hoy» | Hacerlas antes: son S y evitan otro candidato |
| T-58 | Arrastrar tarjetas en el pipeline | Dejarla para después: mover de etapa ya funciona |
| T-04 | Tablero | No cambia la app; no bloquea |

También hace falta:
- **Una computadora limpia.** La de Gabriel tiene Windows 11 Home, que no incluye Windows Sandbox (decisión 3).
- Una memoria USB y una copia del conjunto ficticio (`datos-ficticios.db`, con la app cerrada).

## Punto de entrada

- `package.json` y `package-lock.json`: versión.
- `electron-builder.config.ts`: qué viaja en el paquete.
- `docs/pruebas/T-42-cifrado-empaquetado.md`: cómo se probó el último paquete.
- Archivo nuevo: `docs/pruebas/T-49-instalador-candidato.md`.

## Alcance

Entra:
1. **Versión.** Pasar de `0.0.1` a `0.1.0` (decisión 1). Todos los instaladores hechos hasta hoy dicen 0.0.1 y comparten nombre de archivo.
2. **Generar desde cero.** Worktree nuevo en el commit de `main` ya integrado: `npm ci`, instalar el binario de Electron, `npm run verificar` y `npm run instalador`.
3. **Revisar el paquete.** Listar lo que viaja: sin `.env`, bases, documentos, pruebas ni scripts; un solo binario de SQLite, `win32-x64.node`.
4. **Guardarlo** en `C:\dev\coachapp-instaladores\0.1.0\`, fuera del repo, con un texto que diga versión, commit, fecha, tamaño y SHA-256.
5. **Probarlo en la computadora limpia, sin internet,** con la lista de abajo.
6. **Medir scrypt** con los parámetros de producción (pendiente de T-43): 5 mediciones con el ejecutable instalado corrido como Node (`ELECTRON_RUN_AS_NODE=1`, como en T-42), sin instalar Node.
7. **Evidencia** con capturas sin datos reales y los límites conocidos.

No entra:
- Firmar el instalador, licencia y actualizaciones automáticas (D17). El candidato va sin firma y Windows advierte.
- Actualizar desde otra versión y volver atrás (T-50).
- Restaurar con contraseña y código en otra computadora (T-51).
- Recorrer los siete flujos completos y sus errores (T-52). Aquí solo se comprueba lo básico.
- Ícono propio: hoy sale el de Electron, porque no hay ninguno configurado (decisión 4).
- Corregir lo que falle. Cada falla va en su propia tarea y PR, y después se genera `0.1.1`.

## Prueba en la computadora limpia

**Limpia** significa: nunca tuvo el repo, Node ni la app, y `%APPDATA%\coachapp` no existe. Se apagan el wifi y el cable **antes** de copiar el instalador y no se encienden hasta el paso 9.

| # | Paso | Qué tiene que pasar |
|---|---|---|
| 1 | Anotar edición y versión de Windows, memoria y procesador; comparar el SHA-256 del archivo en la USB | Coincide con el guardado |
| 2 | Instalar con una cuenta normal | No pide contraseña de administrador; crea el acceso directo |
| 3 | Abrir la app | Pide crear la contraseña. La base no existe todavía |
| 4 | Crear la contraseña y anotar el código | Entra en Inicio, vacío y sin errores |
| 5 | Elegir la carpeta de respaldo en la USB | Crea la copia del día y su archivo `.clave` |
| 6 | Crear plan y contacto, convertirlo a cliente y registrar su pago | El dashboard muestra ese ingreso |
| 7 | Cerrar, reiniciar la computadora y abrir | Pide la contraseña; rechaza una incorrecta; con la correcta, todo sigue ahí |
| 8 | Medir scrypt y cronometrar el desbloqueo | Mediana menor que 1,5 s |
| 9 | Repetir la instalación con el archivo marcado como descargado, sin internet y después con internet | Se anota qué aviso muestra Windows y si deja continuar |
| 10 | Desinstalar | `%APPDATA%\coachapp` sigue ahí; al reinstalar y desbloquear, vuelven los datos |

El paso 9 importa porque un archivo copiado por USB no lleva la marca de «descargado de internet», y el del coach sí la llevará. Se simula sin subir nada a ningún lado:

```powershell
Set-Content -Path '.\CoachDesk Setup 0.1.0.exe' -Stream Zone.Identifier -Value "[ZoneTransfer]`nZoneId=3"
```

## Criterios de aceptación

Caso normal
- Los 10 pasos pasan sin internet, salvo la segunda mitad del 9.
- El instalador, su huella y su commit quedan guardados, y la huella del archivo probado es la misma.
- `errores.log` (T-47) no existe al terminar los pasos 1 a 7, o cada línea tiene explicación.
- El título, el nombre y la versión en «Aplicaciones instaladas» son CoachDesk y 0.1.0.

Dato inválido o faltante
- Contraseña de 9 caracteres: no deja continuar.
- Abrir la app instalada con la variable `COACHDESK_DATOS_FICTICIOS=1`: no carga datos ficticios.
- Abrir la app dos veces: se enfoca la ventana que ya estaba.

Servicio externo caído
- USB desconectada al abrir: la app abre, avisa y conserva las copias anteriores.
- Instalar con la app abierta: el instalador lo avisa o la cierra, sin dañar los datos.
- Cortar la instalación a la mitad (cancelar): se puede volver a instalar.

Si falla un paso, T-49 no se cierra: se registra, se corrige en otra tarea, se sube la versión y **se repite la lista completa** con el instalador nuevo.

## Verificación

- `npm run verificar` y `npm run instalador` con su salida real.
- El verificador revisa el contenido del paquete y lanza el ejecutable con la carpeta de datos cambiada a una temporal, como en T-42.
- Gabriel hace los 10 pasos, porque hace falta la computadora física. El planificador le entrega la lista lista para marcar.
- **Ningún dato real en la prueba:** contactos, teléfonos y contraseña son inventados.

## Entrega

- PR 1, rama `chore/version-0-1-0`: solo la versión. Se integra antes de generar el instalador.
- PR 2, rama `docs/instalador-candidato`: evidencia y plan al día.
- Resumen con resultado por paso, medición de scrypt, avisos de Windows textuales y bloqueos.
- El instalador **no** se sube al repo.

## Decisiones de diseño (pendientes de aprobación)

1. **Versión 0.1.0, y la final es ese mismo archivo.** Recomendado: **sí**. Si el candidato pasa T-50 a T-52, T-54 entrega exactamente el archivo probado, sin volver a generarlo. Cada corrección sube el último número. Alternativa: candidato `0.1.0-rc.1` y al final `0.1.0`; es más formal, pero se entrega un archivo distinto del probado.
2. **Qué pendientes entran antes.** Recomendado: T-59, T-62, T-63 y T-64 **antes**; T-58 y T-04 **después**. Cambia la dependencia escrita en el plan, por eso necesita aprobación. Alternativa: hacerlas todas antes.
3. **Computadora limpia.** Recomendado: **otra computadora física**, que T-51 igual necesita. Alternativa: máquina virtual con Windows de evaluación; es gratis, pero scrypt mediría otra cosa y T-51 seguiría pendiente. Una cuenta nueva de Windows en la de Gabriel **no** cuenta como limpia.
4. **Ícono.** Recomendado: **dejar el de Electron** y anotarlo, porque el nombre es provisional. Alternativa: tarea S antes del candidato, con un ícono elegido por Gabriel.
5. **Si scrypt pasa de 1,5 s.** Recomendado: **plan B de T-43** (`N = 2^16`) en su propio PR con verificador y candidato nuevo. Los archivos de clave viejos siguen abriendo, porque guardan sus parámetros. Alternativa: aceptar la espera si la máquina es muy vieja.

## Riesgos

- **Windows bloquea el instalador sin firma.** SmartScreen normalmente deja continuar, pero el Control inteligente de aplicaciones, activo en algunas instalaciones nuevas de Windows 11, puede bloquear sin dar esa opción. Si pasa, no se desactiva la protección para seguir: se registra y D17 (firma, con costo) se adelanta.
- **Falta una pieza que la máquina de desarrollo sí tiene.** Una búsqueda en el binario de SQLite no encontró dependencias de las librerías de Visual C++, pero solo la prueba en la computadora limpia lo confirma.
- **El candidato envejece.** Cualquier cambio de código después obliga a repetir; por eso la tabla de «Antes de empezar» se resuelve primero.
- **Confundir instaladores.** Hay varios «CoachDesk Setup 0.0.1.exe» con código distinto. Desde aquí manda la huella, no el nombre.

## Preguntas para Gabriel

1. ¿Aprobás las 5 decisiones recomendadas, en especial la 2 (qué pendientes van antes)?
2. ¿Tenés una segunda computadora con Windows para esta prueba y para T-51? Si no, T-49 no puede cerrarse como está escrita.
