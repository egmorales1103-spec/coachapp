# Apunte — T-42: la librería que sabe abrir con clave

## 1. Qué se construyó

La app cambió de librería de base de datos: de `better-sqlite3` a `better-sqlite3-multiple-ciphers`, que además puede cifrar. `openDatabase` ahora acepta una clave opcional.
Para el coach no cambia nada: sus datos siguen sin cifrar hasta T-44, que pedirá la contraseña.
Se comprobó que funciona en las pruebas y en la app empaquetada.

## 2. El flujo

1. `openDatabase(ruta, migraciones, { isDevelopment, key })`: si hay clave, `parseDatabaseKey` comprueba que sea de exactamente 32 bytes antes de abrir el archivo.
2. Se abre la conexión. Con clave se fijan `cipher = 'sqlcipher'`, `legacy = 4` y `key = "x'<64 hex>'"` (clave cruda), antes de cualquier lectura.
3. `unlockDatabase` hace una lectura mínima (`SELECT COUNT(*) FROM sqlite_master`). Si falla con `SQLITE_NOTADB` y había clave, lanza `WrongKeyOrCorruptError`.
4. Sigue todo como antes: claves foráneas, comprobación de versión, copia previa a migrar, migraciones y WAL.
5. Sin clave el camino es el mismo de antes del cambio, incluido el error de un archivo que no es una base.
6. `describeStartupError` muestra el mensaje en español del error de clave, sin ruta ni valor.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `package.json` y `package-lock.json` | Cambian la dependencia y quitan `@types/better-sqlite3` (la nueva trae sus tipos) |
| `src/main/db/database-key.ts` | El tipo `DatabaseKey`, la validación, el pragma de la clave y los dos errores |
| `src/main/db/open.ts` | Acepta la clave y la aplica antes de leer |
| `src/main/db/startup-error.ts` | Entiende el error de clave |
| `electron-builder.config.ts` | Ajusta qué viaja y qué se desempaqueta: solo `win32-x64.node` |
| imports en `src/` y `tests/` | Cambio mecánico en un commit aparte |
| `tests/db-encryption.test.ts` | Pruebas de cada criterio de la ficha |
| `docs/pruebas/T-42-cifrado-empaquetado.md` | Salida real de la prueba con la app empaquetada |
| `docs/adr/0002-proteccion-de-datos.md` | Sección «Resultado de T-42» |

## 4. Conceptos nuevos

- **Cifrado de la base (SQLCipher):** el archivo en disco queda ilegible sin la clave; no se encuentran los textos guardados al leer los bytes.
- **Clave cruda:** una clave de 32 bytes aleatorios que se usa tal cual, sin derivarla de una contraseña. La contraseña llega con T-43 y T-44.
- **Tipo con marca (`DatabaseKey`):** un `Uint8Array` que el compilador solo acepta si pasó por `parseDatabaseKey`; no se puede pasar un arreglo cualquiera por error.
- **Binario nativo:** la librería trae código compilado para Windows (`win32-x64.node`). En una app empaquetada debe quedar fuera del archivo `asar` (`asarUnpack`), porque no se puede ejecutar desde adentro.

## 5. Por qué se hizo así

- **No se cifra nada todavía:** cifrar con una clave fija sería dejar la llave puesta, peor que no cifrar porque da una falsa sensación de seguridad (ADR 0002).
- **Un solo error para clave incorrecta y archivo dañado:** SQLite no distingue las dos cosas.
- **Sin clave, el error de siempre:** así el comportamiento actual no cambia; qué se le dice al coach ante una base cifrada lo decide T-44.
- **Cambio de imports en un commit aparte:** se revisa sin leer nada más.
- **Probar el ejecutable empaquetado:** que funcione en las pruebas no garantiza que el binario cargue dentro del instalador.

## 6. Qué podría romperse

- La copia previa a migrar (`writeVerifiedCopy`) y la restauración abren sin clave: con clave y migraciones pendientes la copia previa fallaría, de forma segura. Hoy nadie pasa clave; lo corrige T-46.
- Disco lleno y carpeta de solo lectura reales al crear una base cifrada: no se probaron (solo una carpeta inexistente).
- Falta instalar el instalador real y comprobar que los datos de prueba siguen ahí.
- El binario creció unos 437 KB; el instalador, unos 360 KB.

## 7. Autoevaluación

1. ¿Por qué `openDatabase` valida la clave antes de abrir el archivo?
2. ¿Por qué una clave incorrecta y un archivo dañado dan el mismo error?
3. ¿Por qué no se cifraron los datos existentes en esta tarea?

**Respuestas**

1. Para que una clave inválida (vacía, de otro tamaño o de otro tipo) se rechace sin tocar el archivo ni crear uno a medias.
2. Porque SQLite solo puede decir «esto no es una base de datos» (`SQLITE_NOTADB`); desde afuera no se distingue una clave mala de un archivo roto.
3. Porque cifrar exige una clave que el coach protege con su contraseña (T-43 y T-44); con una clave fija dentro del código el cifrado sería falso.
