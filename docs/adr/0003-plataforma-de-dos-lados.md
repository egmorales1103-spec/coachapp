# ADR 0003 — Plataforma de dos lados: el cliente entra a su propio espacio

- **Estado:** aceptado por delegación el 23 de diciembre de 2026. Gabriel pidió la plataforma y autorizó decidir sin consultarle; puede revisarlo
- **Tipo:** una vía en el protocolo de sincronización y en la migración 5; dos vías en el resto
- **Cambia:** la frase «sus clientes nunca entran» de la ficha de arranque, solo en desarrollo hasta resolver D18 y D32

## Contexto

El coach necesita publicar rutinas, dietas y cobros para que su cliente los vea en el celular, y ver si los cumple. A la vez, CoachDesk tiene que seguir completo sin internet, con su base cifrada como única fuente de verdad (ADR 0001 y 0002). El presupuesto es casi nulo y una sola persona mantiene todo.

## Decisión

Tres piezas en un mismo repositorio, que comparten tipos, validaciones y diseño:

| Pieza | Carpeta | Qué hace |
|---|---|---|
| Escritorio | `src/main`, `src/renderer` | Igual que hoy. Agrega programas, accesos y un sincronizador que corre en segundo plano |
| Servidor | `src/server` | HTTP de Node y SQLite. Guarda publicaciones y registros, y valida permisos en cada petición |
| App del cliente | `src/client` | PWA en React, servida por el mismo servidor y del mismo origen |
| Cuerpo 3D | `src/body`, `src/body-assets` | Visor three.js que usan las dos interfaces |
| Contratos | `src/shared/platform` | Tipos y validaciones que corren en los tres lados |

### Qué sube y qué baja

- **Sube una sola cosa por cliente: su publicación.** Es un documento completo (rutinas, dieta, planes, membresía y cobros propios) con un número de revisión. El servidor no tiene tablas de contactos, notas, pipeline ni ingresos: no puede filtrar lo que nunca recibió.
- Publicar es un acto del coach. La membresía y los cobros suben solo si el coach enciende «Compartir membresía y cobros» para ese cliente; desde ahí se actualizan en cada sincronización.
- **Bajan registros que solo se agregan:** entrenamiento terminado, comida marcada, plan pedido y solicitud de borrado. Cada uno lleva un identificador que crea el celular.

### Por qué no hay duplicados ni pérdidas

1. El celular guarda cada registro en IndexedDB antes de enviarlo y lo reintenta con el mismo identificador. El servidor ignora los repetidos.
2. El servidor numera los registros. El escritorio pide «desde el número N», los guarda y adelanta N en **una sola transacción**; `uid` es único en su base.
3. El servidor recibe el acuse después de esa transacción. Si algo se corta, se repite el paso y no cambia el resultado.
4. Una publicación con revisión menor se rechaza (409) e informa la actual. Si el coach restauró un respaldo viejo, el escritorio salta a la siguiente y vuelve a subir, porque su base manda.

### Permisos

- **Cliente:** cookie de sesión `HttpOnly`, `SameSite=Strict` y `Secure` fuera de desarrollo. El servidor guarda solo la huella SHA-256. El cliente sale de la sesión, **nunca de la petición**: no existe una ruta de cliente que reciba un identificador de otra persona.
- **Coach:** un token aleatorio de 256 bits por instalación, guardado en la base cifrada del coach y como huella en el servidor. Toda consulta filtra por el espacio de trabajo de ese token.
- **Invitación:** 16 caracteres al azar (80 bits), vence en 72 horas, sirve hasta en 3 dispositivos y se puede revocar. Tres, porque en iPhone el navegador y la app instalada no comparten sesión. El código viaja en el fragmento del enlace (`#codigo=`), que el navegador no envía al servidor ni queda en sus registros.
- Revocar cierra las sesiones y borra del servidor la publicación y los registros de ese cliente. Antes, el escritorio baja los registros que le faltan. El servidor recuerda solo el identificador revocado y responde 410 si alguien vuelve a publicarlo: así, restaurar un respaldo viejo no resucita los datos de quien pidió borrarlos. Volver a invitar crea un identificador nuevo.
- Límite de intentos por dirección, cuerpo máximo de 1,5 MB, comprobación de origen en cada escritura y ningún dato personal en los registros.

### Encendido

El acceso de clientes está **apagado por defecto**. Se enciende solo con `COACHDESK_ACCESO_CLIENTES=1` y nunca en la app empaquetada, sin importar la variable. El servidor no arranca fuera de desarrollo sin una variable que hoy ninguna configuración define. Con el acceso apagado, el coach conserva el cuerpo interactivo y sus plantillas, que no se asocian a ninguna persona. Asignar, invitar y publicar quedan ocultos y también rechazados en el proceso principal.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| Supabase o Firebase | Exige crear cuentas y ata el protocolo a un proveedor. Los permisos por fila son fáciles de equivocar cuando hay datos sensibles |
| Next.js y Postgres (stack por defecto) | Otro proceso y otra base que instalar para probar en esta computadora. El volumen por coach es de kilobytes: SQLite alcanza y la capa de datos queda aislada en un archivo si hay que cambiarla |
| Sincronizar la base completa (CRDT, ElectricSQL, PowerSync) | Subiría datos que el cliente nunca debe ver. Aquí cada dato tiene un solo dueño, así que no hay conflictos que resolver |
| Que el celular se conecte directo a la computadora del coach | Funciona solo si está encendida y en la misma red, y abre un puerto en ella |
| App nativa o Capacitor | Cuentas de tienda, costo y revisión. La PWA se instala con un enlace |
| Contraseña o correo para el cliente | Más datos personales y un correo que enviar. El enlace que vence alcanza para esta etapa |
| Cifrado de extremo a extremo | Es la mejor protección y el protocolo lo permite (la publicación es un solo documento). Se deja para después de D32: complica la recuperación y hoy solo hay datos ficticios |

## Consecuencias

- Al publicarse habrá un servidor que mantener, actualizar y respaldar. Hoy no existe ese costo.
- El servidor puede leer lo publicado. Antes de usar datos reales hacen falta HTTPS, disco cifrado y el criterio de D18 y D32.
- `platform_settings.server_token` viaja en los respaldos del coach, que están cifrados.
- Si el coach revoca y vuelve a invitar, el cliente empieza sin historial en el servidor. El historial del coach se conserva.
- La migración 5 agrega seis tablas y no toca las existentes. No siembra filas, porque el arranque cifrado decide si una base tiene datos contando filas.

## Precisiones después de la primera verificación

- `GET /api/coach/status` devuelve hasta dónde acusó el servidor y, por cada acceso vigente, el identificador, el nombre publicado, la revisión publicada y la fecha del primer ingreso. El escritorio lo consulta al empezar cada sincronización.
- Si la revisión del servidor no coincide con la local, se publica de nuevo con una revisión mayor. Así un respaldo restaurado vuelve a mandar.
- Si el servidor recuerda un acuse menor que el del escritorio, volvió a una copia anterior: el cursor retrocede hasta ese acuse y los repetidos se descartan por su identificador.
- Un acceso que está en el servidor y no en la base se muestra al coach para que decida. No se retira solo, porque abrir un respaldo viejo en otra computadora dejaría afuera a clientes reales.
- `DELETE …/access?through=N` retira el acceso si el coach ya bajó los registros de esa persona hasta N. Si hay otros más nuevos responde 409 `events-pending`; el escritorio los baja y repite.
- El escritorio solo da por hecha una operación con la respuesta exacta del contrato. Un 404, un 410 sin `access-revoked` o una página HTML son fallos y se reintentan.
- Pedir el borrado y descargar la copia propia exigen sesión, pero no la aceptación del texto: nadie tiene que aceptar para poder irse.
