# Ficha de tarea — T-05: aplicar migraciones versionadas al abrir

Estado: **borrador para aprobar** · Entrega 0 · Tamaño M (una sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (migraciones)

## Objetivo

Que la app, al abrir la base, aplique en orden las migraciones que falten, y que **frene con un mensaje claro** si una migración falla o si la base es de una versión más nueva que la de la app. Esta tarea construye el mecanismo; **no crea ninguna tabla del negocio** (la primera es T-07).

## Depende de

- T-02 (PR 1 integrado): cumplida.
- Ninguna decisión pendiente la bloquea.
- Le siguen T-06 (copia previa con `VACUUM INTO`) y T-07 (migración 1). T-06 **no** forma parte de esta tarea.

## Punto de entrada

- `src/main/db/open.ts`: único lugar que abre la base.
- `src/main/index.ts`: donde se abre al arrancar; ahí se decide qué ve el usuario si el arranque se frena.
- Pruebas: `tests/db-open.test.ts` como modelo; las nuevas van en un archivo propio.

## Alcance

Entra:
- Un corredor de migraciones que lea la versión actual de la base, aplique las pendientes en orden y registre la nueva versión.
- Cada migración se aplica dentro de una transacción: si falla, no queda nada a medias.
- Si la base tiene una versión mayor que la última migración conocida, no se toca y se muestra un mensaje.
- Un mensaje claro y en español cuando el arranque se frena (sin datos personales).

No entra:
- Copia previa de la base y vuelta atrás (T-06).
- Tablas reales del negocio (T-07 en adelante). Las pruebas usan tablas inventadas.
- Librerías nuevas de migraciones: se escribe con código propio. Si hiciera falta una dependencia, se pide aprobación antes.

## Criterios de aceptación

Caso normal
- Una base nueva queda en la última versión tras abrirse.
- Una base ya al día no se modifica al abrirla otra vez (abrir dos veces no repite migraciones).
- Las migraciones se aplican en orden, de la versión actual a la última, sin saltarse ninguna.

Dato inválido o faltante
- Si una migración falla a la mitad, se deshace toda, la versión de la base no cambia y se muestra un mensaje claro.
- Si la base es de una versión más nueva que la de la app, la app no la modifica, no la abre para trabajar y explica que hay que usar una versión más reciente.
- Migraciones mal numeradas (repetidas o con huecos) se detectan al arrancar y la app avisa, en lugar de aplicarlas.

Servicio externo caído
- Si el archivo está bloqueado, es de solo lectura o el disco está lleno, la app muestra un error claro y conserva el archivo intacto.

## Verificación

- `npm run verificar` (tipos, lint, pruebas y build) con la salida real adjunta en el PR.
- Pruebas automáticas para cada criterio de arriba, con bases temporales.
- Verificador independiente: otra sesión, sin ver la implementación, intenta romperlo con una migración que falla y con una base de versión futura.
- Prueba manual: `npm run dev` con una base nueva y con una base marcada con una versión mayor.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- Bloqueos pendientes.
- PR de menos de 400 líneas, en una rama `feat/migraciones-al-abrir`.
- Antes del merge, Gabriel le explica el cambio a Claude. Si hay conceptos nuevos, se escribe el apunte.

## Decisiones de diseño a confirmar antes de programar

1. **Dónde se guarda la versión de la base:** recomendado `PRAGMA user_version`, que ya trae SQLite y no necesita una tabla extra. Alternativa: una tabla propia de migraciones, que permite guardar fecha y nombre.
2. **Dónde viven las migraciones:** recomendado como código TypeScript numerado en `src/main/db/migrations/`, para que viajen dentro del instalador sin depender de rutas de archivos.
3. **Qué ve el usuario si el arranque se frena:** recomendado un cuadro de error de la app y cerrar, sin abrir la ventana principal.
