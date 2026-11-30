# Ficha de tarea — T-06: copia previa con `VACUUM INTO` antes de migrar

Estado: **aprobada por Gabriel Morales el 24 de noviembre de 2026, con las cuatro recomendaciones de diseño** · Entrega 0 · Tamaño S (media sesión) · Verificador independiente: **sí** · Revisión humana: **sí** (migraciones y respaldo)

## Objetivo

Que, antes de aplicar migraciones a una base que **ya existía y tiene migraciones pendientes**, la app guarde una copia consistente del archivo con `VACUUM INTO`, y que se pruebe que esa copia sirve para volver atrás si la migración falla. Es la red de seguridad que usará T-07 (primera tabla real).

## Depende de

- T-05 (mecanismo de migraciones): cumplida, en la rama `feat/migraciones-al-abrir`. **Antes de empezar, T-05 debe estar integrada en `main`** (o esta rama debe salir de ella).
- Ninguna decisión pendiente la bloquea. D30 (política de copias) **no** aplica todavía: aquí solo se hace *una* copia previa; el orden, la carpeta elegida y el borrado de copias viejas son T-37/T-38.
- Le siguen T-07 y T-42 (cambio de librería).

## Punto de entrada

- `src/main/db/open.ts`: único lugar que abre la base; la copia se dispara aquí, justo antes de `runMigrations`.
- `src/main/db/migrate.ts`: ya sabe la versión actual y cuáles migraciones faltan; la decisión «¿hace falta copiar?» sale de ahí.
- Regla: los respaldos usan `VACUUM INTO`, nunca `db.backup()` (ADR 0002; `db.backup()` falla con la base cifrada).
- Pruebas: `tests/db-migrate.test.ts` y `tests/db-open.test.ts` como modelo; las nuevas, en un archivo propio (`tests/db-premigration-copy.test.ts`).

## Alcance

Entra:
- Una función que genere la copia con `VACUUM INTO` hacia un archivo con nombre que lleve la versión de origen y la fecha (p. ej. `datos.db.antes-de-v2-2026-11-24.bak`), en la misma carpeta de datos.
- Disparar la copia **solo** cuando: el archivo ya existe con datos (versión actual ≥ 1) **y** hay al menos una migración pendiente. Una base nueva (versión 0) y una base al día no generan copia.
- Si la copia falla (disco lleno, carpeta bloqueada), **no se migra**: se frena el arranque con un mensaje claro y la base queda intacta.
- Comprobar la copia antes de migrar: se abre, `PRAGMA integrity_check` da `ok` y su `user_version` coincide con el de origen.
- Una prueba de **vuelta atrás**: se aplica una migración que falla, y la copia se abre y tiene exactamente los datos de antes. (Restaurar desde la interfaz es T-40; aquí solo se prueba que la copia es utilizable.)
- Mensajes en español, sin rutas ni datos personales (la ruta lleva el usuario de Windows).

No entra:
- Elegir carpeta de respaldos, un respaldo por día, conservar las últimas 3 y borrar viejas (T-37/T-38, D30).
- Restaurar desde pantalla (T-40/T-41).
- Cifrado y archivo de clave de la copia (T-42, T-46).
- Librerías nuevas: `VACUUM INTO` ya viene con better-sqlite3. Si hiciera falta una dependencia, se pide aprobación antes.

## Criterios de aceptación

Caso normal
- Base existente en versión N con migraciones pendientes: se crea la copia, se comprueba y recién entonces se migra. La copia queda con la versión N y los mismos datos.
- Base nueva (versión 0): no se crea copia.
- Base ya al día: no se crea copia ni se modifica el archivo.
- Abrir dos veces seguidas no deja copias repetidas ni sobrescribe una anterior distinta.

Dato inválido o faltante
- Migración que falla después de la copia: la base queda en la versión N (T-05 ya lo garantiza), la copia sigue ahí y se puede abrir con sus datos intactos; el mensaje la menciona sin mostrar la ruta.
- Copia que no pasa la comprobación (vacía o dañada): no se migra y se avisa.
- Base de versión futura o con numeración inválida: no se copia ni se toca (se frena antes, como en T-05).

Servicio externo caído
- Disco lleno o carpeta de solo lectura al copiar: no se migra, el archivo original no cambia, mensaje claro (extender `describeStartupError`).
- Archivo bloqueado por otro programa: igual, sin cambios y con aviso.
- Si ya existe un archivo con el nombre de la copia, no se pisa: se elige otro nombre o se frena con aviso (decidir en el plan).

## Verificación

- `npm run verificar` (tipos, lint, pruebas y build) con la salida real adjunta.
- Pruebas automáticas para cada criterio, con bases y carpetas temporales; el disco lleno y el solo lectura se simulan.
- Verificador independiente: otra sesión, sin ver la implementación, intenta romperlo con (a) una migración que falla a la mitad, (b) una copia truncada a mano, (c) una carpeta de solo lectura, (d) abrir la app dos veces.
- Prueba manual: `npm run dev` con una base de prueba en versión baja y una migración de prueba pendiente; comprobar que aparece la copia y que se abre con un visor de SQLite.

## Entrega

- Resumen del cambio y por qué cada decisión no obvia.
- Archivos tocados y comandos ejecutados, con su salida real.
- Bloqueos pendientes.
- PR de menos de 400 líneas, en una rama `feat/copia-previa-a-migrar`.
- Antes del merge, Gabriel le explica el cambio a Claude. Si hay conceptos nuevos (`VACUUM INTO`, `integrity_check`), se escribe el apunte.

## Decisiones de diseño a confirmar antes de programar

1. **Dónde se guarda la copia previa:** recomendado en la misma carpeta de datos, con la versión y la fecha en el nombre. Alternativa: subcarpeta `copias/`, que ordena mejor y prepara T-37. Si se elige la subcarpeta, es la misma que usará D30.
2. **Qué pasa con las copias previas viejas:** recomendado **no borrar ninguna** en esta tarea (el borrado es T-37 y CLAUDE.md pide aprobación para borrar). Se acumulan solo cuando hay una migración real, así que es poco.
3. **Dónde vive la lógica:** recomendado un archivo nuevo `src/main/db/premigration-copy.ts` que `open.ts` llama, para que `migrate.ts` siga sin tocar el disco.
4. **Qué ve el usuario si la copia falla:** recomendado el mismo cuadro de error de T-05, con un texto propio («No se pudo guardar la copia de seguridad; no se cambió nada»).

## Riesgos

- `VACUUM INTO` falla si el archivo destino ya existe: hay que decidir el nombre antes (decisión 1).
- Copiar con la base abierta en WAL: se hace antes de pasar a WAL, como ya ocurre con `runMigrations`, o `VACUUM INTO` igual da una copia consistente; la prueba lo confirma.
- Hasta T-07 no hay migraciones reales, así que las pruebas usan tablas inventadas.
