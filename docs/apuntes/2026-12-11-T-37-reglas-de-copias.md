# Apunte — T-37: las reglas de las copias de respaldo

## 1. Qué se construyó

Un conjunto de reglas que deciden cómo se llama cada copia de respaldo, si hoy toca hacer la copia del día y cuáles copias viejas se pueden borrar.
Hay tres clases de copia: la diaria, la que se hace antes de actualizar la base y la que se hará antes de restaurar.
Las reglas no leen ni borran archivos; eso lo hace T-38.

## 2. El flujo

1. Alguien (T-38) lista los nombres de archivo de una carpeta.
2. `parseCopyName` reconoce cuáles son copias y de qué clase, y saca la fecha del nombre.
3. `needsDailyBackup` dice si falta la copia de hoy.
4. Después de crear una copia nueva, `copiesToRemove` devuelve los nombres que sobran, de la más vieja a la más nueva. Quien la llamó los borra.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/main/backup/rules.ts` | Nombres, reconocimiento y qué conservar |
| `tests/backup-rules.test.ts` | Pruebas, incluida una con los nombres reales de la copia previa a actualizar |

## 4. Conceptos nuevos

- **Función pura:** devuelve siempre lo mismo para las mismas entradas y no toca nada de afuera (ni disco ni reloj). La fecha de hoy entra como parámetro. Por eso se prueba con listas de nombres inventadas.
- **Lista blanca por nombre exacto:** una copia es solo lo que coincide con un patrón estricto. Todo lo demás en la carpeta (fotos, archivos a medio escribir, fechas imposibles como el 30 de febrero) se trata como ajeno y nunca se borra.
- **Ordenar por lo que dice el nombre:** la antigüedad sale de la fecha y el número del nombre, no de la fecha del archivo, que cambia al copiarlo.

## 5. Por qué se hizo así

- **Reloj atrasado:** si hay una copia con fecha posterior a la recién hecha, no se borra ninguna. Sin esto, varios días con el reloj mal harían que cada copia nueva borrara la del día anterior. El costo es que las copias se acumulan hasta que llegue esa fecha.
- **Las previas a actualizar se podan por versión de la base**, no por cantidad (se amplió en T-38): conservar solo las últimas 3 podía borrar la copia que permite volver al instalador anterior.
- La copia recién hecha nunca está en la lista de borrado, aunque su fecha sea vieja.
- En desarrollo la lista siempre sale vacía: nunca se borra nada mientras se programa (D30).

## 6. Qué podría romperse

- Si el reloj estuvo adelantado una vez y quedó una copia con fecha futura, no se borra ninguna de esa clase hasta que llegue esa fecha, y nada lo avisa.
- Al corregir un reloj atrasado, lo primero que se borra son las copias hechas durante el atraso, que tienen los datos más nuevos.
- Solo se reconocen años de 2000 a 2100; una copia con otra fecha no se reconoce y nunca se borra.
- `datos.db` está escrito en dos lugares (`rules.ts` e `index.ts`); si cambia en uno solo, las copias dejan de reconocerse.

## 7. Autoevaluación

1. ¿Por qué `copiesToRemove` no lee la carpeta él mismo?
2. ¿Qué pasa con un archivo `foto.jpg` o con `coachapp-respaldo-2026-02-30.db` en la carpeta?
3. ¿Por qué no se borra nada si hay una copia con fecha posterior a la recién hecha?

**Respuestas**

1. Para que sea pura: así se prueba con listas inventadas y sin riesgo de borrar archivos de verdad.
2. Nada: no coinciden con el patrón de una copia, así que nunca aparecen en la lista de borrado.
3. Porque probablemente el reloj estuvo mal; borrar «las más viejas» por fecha podría eliminar copias recientes. Es más seguro acumular que perder datos.
