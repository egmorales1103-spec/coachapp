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
