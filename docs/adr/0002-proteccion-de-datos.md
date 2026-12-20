# ADR 0002 — Protección de los datos locales (D15)

- **Estado:** aceptado por Gabriel Morales el 22 de noviembre de 2026
- **Tipo:** una vía cuando haya datos reales; barata de cambiar mientras solo haya datos ficticios

## Contexto

La app no tiene cuentas. Sin protección, quien abra la computadora, robe el disco o encuentre la USB del respaldo lee contactos, teléfonos y deudas. Esto dice la Ley 8968:

| Artículo | Qué implica |
|---|---|
| 10 | El responsable de la base adopta medidas técnicas contra pérdida y acceso no autorizado, acordes al desarrollo tecnológico actual. No se registran datos en bases que no garanticen su seguridad |
| 5 | Consentimiento expreso y por escrito (físico o electrónico), informando antes el uso |
| 7 | Acceso, corrección y supresión gratuitos, en cinco días hábiles |
| 9 | **Prohíbe tratar datos de salud**, salvo excepciones; el consentimiento no aparece entre las que enumera |
| 2 | Excluye bases de uso exclusivamente interno que no se comercialicen. Falta confirmar si cubre a un coach |

## Decisión

1. **Desarrollo:** sin cifrado y solo con datos ficticios. Un único módulo abre la base, para poder cambiarlo en un solo lugar.
2. **Antes de que un coach real use la app:** archivo y respaldos cifrados, con una contraseña que se pide al abrir y un **código de recuperación** que se guarda en papel. Es una contraseña local, no una cuenta.
3. **Datos de salud:** no se programa ninguna función que los guarde hasta tener el criterio de un abogado (D18).
4. **Librería:** `better-sqlite3-multiple-ciphers` 13.2.0 reemplaza a better-sqlite3. Misma interfaz, licencia MIT, y su autor también mantiene better-sqlite3.

**Spike S2 (etapa 3, máximo un día).** Comprobar con esa librería que: abre con la contraseña y rechaza una incorrecta, el respaldo queda cifrado, se restaura en otra computadora y el código de recuperación funciona. Si falla, este ADR se revisa.

**Resultado de S2 (22 de noviembre de 2026): pasa con una condición**, en Node 24 y en Electron 45.

| Prueba | Resultado |
|---|---|
| Abre con la clave y rechaza una incorrecta; otro SQLite no lo abre | Pasa |
| Restaura en otra carpeta con la contraseña y con el código de recuperación | Pasa (no se probó en otra computadora física) |
| `db.backup()` con la base cifrada | **Falla** |
| `VACUUM INTO` con la base cifrada, y la copia queda cifrada | Pasa |

Por eso los respaldos usan `VACUUM INTO` desde el inicio, aun sin cifrar. Además, la clave va en un archivo aparte, protegida por la contraseña y por el código: **cada respaldo debe llevar ese archivo o no se podrá abrir**. No hace falta otra librería: se usa el módulo `crypto` de Node.

## Resultado de T-42 (12 de diciembre de 2026)

La app ya usa `better-sqlite3-multiple-ciphers` 13.2.0 y `openDatabase` acepta una clave de 32 bytes. Los datos de hoy siguen sin cifrar hasta T-44.

- Esquema: SQLCipher 4 (`cipher = 'sqlcipher'`, `legacy = 4`) con clave cruda de 32 bytes. Funciona con `VACUUM INTO` y con WAL.
- Una clave incorrecta o una base cifrada abierta sin clave lanzan un solo error, `wrong-key-or-corrupt`, porque SQLite no distingue una clave mala de un archivo dañado.
- Comprobado en las pruebas, en la app empaquetada y en el ejecutable como Node (ver `docs/pruebas/T-42-cifrado-empaquetado.md`).
- Instalador: 122 240 791 bytes antes (compilación vieja) y 122 599 452 después; el binario de Windows pasó de 2 021 888 a 2 458 624 bytes. SQLite 3.54.1 en ambas.
- Pendiente para T-46: la copia previa a migrar y la restauración abren copias sin clave.

## Resultado de T-43 a T-46 (16 de diciembre de 2026)

El cifrado está encendido desde T-44b. Las pantallas de contraseña llegan con T-45.

- El archivo de clave `datos.db.clave` guarda la clave en dos sobres (contraseña y código de recuperación) con scrypt y AES-256-GCM de `node:crypto`.
- Para cifrar una base sin cifrar se usa `VACUUM INTO` sin clave y después `PRAGMA rekey` sobre la copia. `VACUUM INTO` con la clave en la URI y `sqlcipher_export` no funcionaron.
- `VACUUM INTO` desde una base cifrada conserva la misma clave.
- Las copias de respaldo viejas sin cifrar se restauran con un copiador propio (`src/main/restore/encrypt-plain-copy.ts`), aceptado por Gabriel. **Cada migración nueva debe revisarlo:** puede fallar con columnas generadas, FTS5 o tablas cuyo nombre empiece con `sqlite` más otro carácter; renumera las filas de tablas sin `INTEGER PRIMARY KEY`, y no conserva `application_id`, `page_size` ni `auto_vacuum`.
- El desarrollo con datos propios (`npm run dev`) queda cifrado; el conjunto ficticio sigue sin cifrar.
- Pendiente para T-49: volver a medir scrypt en una computadora limpia (800 a 1284 ms en Electron con la máquina ocupada; umbral 1,5 s; plan B `N = 2^16`).

## Resultado de T-65 (20 de diciembre de 2026)

Desde el instalador 0.1.1, la app instalada no se puede abrir en modo de depuración ni usar como Node, y no carga un `app.asar` modificado (ver `docs/pruebas/T-65-cerrar-modo-de-depuracion.md`).

- Fusibles en `CoachDesk.exe`: sin modo Node, sin `NODE_OPTIONS`, sin `--inspect`, integridad de `app.asar` y carga solo desde él. También impiden abrir el depurador de Node sobre la app ya desbloqueada desde otro programa.
- `--remote-debugging-port` y `--remote-debugging-pipe` no tienen fusible: la app empaquetada sale antes de abrir la ventana y anota `startup/debugging-switch` en `errores.log`.
- Sin herramientas de desarrollo en la app instalada.
- **Límite hasta que haya firma (D17):** quien puede escribir en la carpeta de instalación puede volver a encender los fusibles en el `.exe` o cambiar el binario de SQLite, que queda fuera de la integridad. El verificador lo comprobó sobre copias.
- Pendiente para T-66: `--no-sandbox --gpu-launcher` todavía ejecuta un programa ajeno.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| No cifrar y confiar en Windows | Deja abierta la USB del respaldo y depende de cómo esté configurada cada computadora |
| PIN sin cifrado | Oculta la pantalla, pero el archivo se abre con cualquier visor de SQLite. Da una seguridad falsa |
| Cifrar con una clave guardada por Windows (`safeStorage`) | Cómodo, sin contraseña, pero solo ese usuario de Windows puede leerla: si se daña la computadora, el respaldo no se abre en otra |
| Cifrar desde el primer día | No protege a nadie mientras los datos sean ficticios y dificulta revisar la base mientras se aprende |

## Consecuencias

- El MVP suma una tarea: pantalla de contraseña, código de recuperación y sus pruebas, con verificador independiente.
- **Si el coach pierde la contraseña y el código, pierde sus datos.** Nadie puede recuperarlos, tampoco Master Solution. Debe decirse al comprar.
- El cifrado no protege de un virus ni de alguien que use la computadora con la app ya abierta.
- Ningún coach tendrá que migrar, porque el cifrado llega antes que los datos reales. Si hiciera falta, la librería puede cifrar una base existente, con limitaciones en modo WAL.

Fuentes: [texto de la Ley 8968](https://www.archivonacional.go.cr/web/normativa/ley8968.docx), [SQLite3 Multiple Ciphers](https://utelle.github.io/SQLite3MultipleCiphers/docs/configuration/config_sql_pragmas), [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage). La lectura de la ley no sustituye a un abogado.
