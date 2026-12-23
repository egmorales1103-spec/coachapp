# Documento de entrega — CoachDesk

**Borrador parcial, 23 dic 2026.** Se escribe ahora porque Gabriel pidió avanzar T-52 y T-53 en la misma sesión, aunque T-50 y T-51 (actualización/vuelta atrás y restaurar en otra computadora) siguen sin terminar. Por eso este documento marca con cuidado qué se probó y qué no: nada de lo escrito abajo sale de leer el código, todo salió de ejecutar la app instalada (candidato 0.1.2) o de la evidencia ya escrita de tareas anteriores.

## 1. Qué se entrega

| Dato | Valor |
|---|---|
| Nombre | CoachDesk (nombre provisional) |
| Versión | 0.1.2 |
| Commit | `c2992b9` (árbol `3a2eb87`), rama `main` |
| Instalador | `CoachDesk Setup 0.1.2.exe` |
| Huella SHA-256 | `14ab69f71464d834920a28bf55a14aa8c04f21838a7a2b85053f8563e1a6658b` |
| Fecha | 23 de diciembre de 2026 |
| Firma | Sin firma digital (D17 sigue pendiente) |

## 2. Qué hace

1. Registrar y seguir un contacto, con su etapa (lead, contactado, negociando, cliente, ex cliente o perdido).
2. Convertir un contacto en cliente con un plan y una membresía mensual.
3. Generar los cobros de cada membresía, uno por mes, automáticamente.
4. Registrar pagos y anularlos con motivo, sin borrar nada.
5. Mandar un recordatorio de pago por WhatsApp con un texto fijo.
6. Ver un panel de inicio con ingresos, por cobrar, vencidos, leads nuevos y seguimientos atrasados.
7. Respaldar los datos todos los días y restaurar una copia, en la misma computadora o en otra.

Todo funciona sin internet, salvo el recordatorio de WhatsApp.

## 3. Qué no hace

- Pasarela de pago ni facturación electrónica: un pago registrado en la app no es un comprobante fiscal.
- Correos automáticos.
- Varios usuarios ni sincronización en la nube: los datos viven solo en la computadora donde está instalada.
- Biblioteca de ejercicios, rutinas, exportar a PDF o progreso con gráficas (quedan para después del MVP).
- Guardar datos de salud: ningún campo los pide, y las notas de seguimiento avisan que no se escriban ahí.
- Activarse ni actualizarse sola: no hay licencia ni actualizaciones automáticas todavía (D17 pendiente).

## 4. Qué quedó sin probar, y por qué

- **Sin computadora limpia ni sin internet** (T-49): todas las pruebas de instalación se hicieron en la computadora de desarrollo, que ya tiene Node y el repositorio. No se probó en una computadora recién comprada.
- **Actualizar una versión y volver a la anterior** (T-50): se hizo un ensayo automático con instaladores reales y no se perdieron datos, pero la verificación independiente que debía intentar perderlos a propósito (cambiar el orden, cortar a la mitad) se interrumpió y no se repitió. Una revisión del código (sin ejecutar la app) no encontró puntos donde un corte a mitad de camino deje los datos a medias, pero esa revisión no reemplaza la prueba real.
- **Restaurar en otra computadora** (T-51): queda una guía paso a paso lista (`docs/pruebas/T-51-guia-otra-computadora.md`), pero no se ejecutó: hace falta una segunda computadora física, que no estaba disponible en esta sesión.
- **El recorrido completo de los cuatro criterios y los siete flujos** (T-52): de los cuatro criterios, se probaron el 1 (un lead llega a cliente sin volver a escribir sus datos) y el 3 (el dashboard coincide con los cobros). **No se probó:** abrir la app dos veces el mismo día y cambiar el reloj de Windows (criterio 2), ni borrar el archivo de datos y restaurarlo (criterio 4). De los siete flujos, se probaron completos los de contactos, convertir a cliente, generar cobros y registrar un pago (con su caso de dato inválido); **no se probó** el recordatorio por WhatsApp con un cobro pendiente, ni respaldar y restaurar de punta a punta. **No se probaron** las cuatro fallas externas que pide la ficha (sin internet, sin WhatsApp, archivo bloqueado, disco lleno): las de reloj, sin internet y disco lleno quedaron para que Gabriel las haga aparte, porque afectan a toda la computadora.
- **Verificador independiente de T-52**: no se hizo en esta sesión.

## 5. Límites conocidos sin tarea propia

Tomados de `docs/plan.md`, en palabras simples:

- Si una actualización falla varias veces seguidas, las copias previas a la migración se acumulan sin que nada las borre.
- Si se corta la copia de seguridad justo quedando a la mitad, queda un archivo suelto sin terminar, que no se limpia solo.
- El mensaje de "archivo bloqueado" no dice qué otro programa lo tiene abierto.
- Elegir una copia de respaldo con "Buscar otra copia…" puede mostrar "Fecha desconocida" si el nombre del archivo no sigue el formato esperado.
- Si el reloj de Windows queda adelantado, las copias de respaldo se acumulan sin avisar.
- Cambiar de sección mientras WhatsApp está abriendo permite abrirlo dos veces.

## 6. Cómo se vuelve atrás (resumen)

Si una versión nueva da problemas: se reinstala la versión anterior y se restaura la copia de seguridad que la app guarda automáticamente antes de cada actualización, desde la pantalla "Respaldo". Los pasos completos y probados están en T-50, que sigue sin terminar (ver sección 4); hasta que no esté, este resumen no se debe seguir al pie de la letra con datos que importen.

## 7. Dónde está la evidencia

- `docs/pruebas/T-49-instalador-candidato.md`
- `docs/pruebas/T-50-actualizacion-y-vuelta-atras.md` y `T-50-estado-y-tiempos.md`
- `docs/pruebas/T-52-recorrido-app-instalada.md`
- `docs/pruebas/T-51-guia-otra-computadora.md` (guía, sin ejecutar)
- `docs/plan.md` y `docs/plan_crm.json`: estado de cada tarea, con quién aprobó qué

## 8. Lo que falta para un coach real

- **D32 (Ley 8968):** sin resolver. Opciones y preguntas preparadas en `docs/tareas/T-48-opciones-consulta-legal.md`, para una consulta con un abogado (pendiente, con Arnoldo).
- **D17 (licencia, actualizaciones, firma del instalador):** sin resolver.
- **T-01 (proteger la rama `main`):** resuelta el 23 dic 2026 : el repositorio se hizo público y GitHub ya exige PR con pruebas en verde para cualquier cambio a `main`, incluso para quien lo administra.

---

*Este documento no reemplaza la ficha de arranque (`docs/ficha_arranque.md`) ni los ADR. Se actualiza cuando T-50, T-51 y T-52 terminen.*
