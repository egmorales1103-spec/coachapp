# Consentimiento, exportación y borrado (diseño)

Estado: **diseño, pendiente de D18 y D32.** Lo que ya corre es solo para desarrollo con datos ficticios. Nada de esto reemplaza el criterio de un abogado.

## Qué datos toca

| Dato | Dónde vive | Quién lo ve |
|---|---|---|
| Nombre del cliente, rutinas, dieta, planes | Escritorio; copia publicada en el servidor | El coach y ese cliente |
| Membresía y cobros propios | Igual, solo si el coach los comparte | El coach y ese cliente |
| Entrenamientos, comidas marcadas, plan pedido | Celular, servidor y escritorio | El coach y ese cliente |
| Teléfono, notas, pipeline, seguimientos, ingresos | Solo escritorio | Solo el coach |

No se piden lesiones, enfermedades, peso ni medidas. Los campos de texto del coach y del cliente advierten que no se escriban ahí. Una rutina o una dieta igual puede dejar ver algo de salud: por eso todo queda apagado hasta tener respuesta de D18.

## Consentimiento

1. El cliente abre el enlace, entra y ve **antes que cualquier dato** qué se guarda, para qué, quién lo ve, cómo pedir una copia y cómo borrarlo.
2. Acepta con un botón. El servidor guarda la versión del texto y la hora. Sin aceptación vigente, las rutas de datos responden 403, salvo dos: descargar la copia propia y pedir el borrado. Nadie tiene que aceptar para poder irse.
3. Si el texto cambia, sube `CONSENT_VERSION` y se vuelve a pedir.
4. Puede retirarlo: es lo mismo que pedir el borrado.

Falta decidir con el abogado: el texto final, si el art. 9 permite tratar esto con consentimiento, y el caso de menores de edad.

## Exportación

`GET /api/client/export` devuelve un JSON con todo lo que el servidor tiene de ese cliente: publicación, registros, consentimiento, primer ingreso y sesiones abiertas. Exige sesión, pero no aceptación. El cliente lo baja desde «Mi cuenta». Lo que solo está en el escritorio se pide al coach; esa exportación es parte de T-48.

## Borrado

1. El cliente lo pide desde «Mi cuenta». No hace falta haber aceptado el texto y funciona aunque su espacio esté lleno. Queda como un registro más y el coach lo ve al sincronizar.
2. El coach revoca el acceso. Si quedan registros sin bajar, el escritorio los baja primero. El servidor borra publicación, registros, sesiones, invitaciones y consentimiento de ese cliente, también del archivo auxiliar de la base, y recuerda solo el identificador retirado.
3. En el escritorio, los cobros no se borran (D11). Cómo borrar lo demás y qué pasa con los respaldos depende de D32.

Plazo propuesto: cinco días hábiles, el que cita el ADR 0002 para el art. 7. Falta confirmarlo.
