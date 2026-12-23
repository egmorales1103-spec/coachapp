# Guía del coach — CoachDesk

**Borrador parcial, 23 dic 2026.** Escrita con lo que ya se probó en la app instalada. Las secciones marcadas **"sin probar todavía"** no se deben seguir al pie de la letra: están escritas con lo que el plan dice que debería pasar, pero nadie lo ejecutó paso a paso. Esta guía se termina de escribir cuando T-50, T-51 y T-52 estén completas.

CoachDesk es una app para vos, el entrenador. Tus clientes nunca la usan ni la ven. Todo lo que anotás queda guardado solo en tu computadora: la app no manda nada a internet, salvo cuando vos elegís mandar un recordatorio por WhatsApp.

## Instalar

**Sin probar todavía.** Cuando abrís el instalador (`CoachDesk Setup`), Windows va a mostrar un aviso porque el archivo no tiene una firma digital todavía — es nuevo, no un virus, pero Windows avisa igual con cualquier programa sin firmar. No se escribe acá el texto exacto del aviso porque todavía no se probó la instalación real con el instalador (ver el documento de entrega, sección 4); cuando se pruebe, esta sección se completa con los botones exactos que hay que tocar para seguir.

No hace falta ser administrador de la computadora para instalar CoachDesk.

## La primera vez que la abrís

1. La app te pide crear una **contraseña**, de al menos 10 caracteres. La vas a escribir cada vez que abras la app.
2. Te muestra un **código de recuperación** de 20 caracteres. **Anotalo en papel y guardalo lejos de la computadora** (no en un archivo, no en una foto del celular que se sincronice a la nube).
3. Te pide escribir ese código para confirmar que lo anotaste bien.
4. **Si perdés la contraseña y el código de recuperación, perdés tus datos. Nadie puede recuperarlos — tampoco Master Solution.** No hay una puerta trasera.
5. Elegís una carpeta para guardar la copia de seguridad diaria. **Sin probar todavía** cuál es el mejor lugar (USB o carpeta de un servicio de nube como OneDrive); el plan recomienda una memoria USB.

## El día a día

- **Agregar un contacto:** escribís el nombre (obligatorio) y el teléfono (opcional). Entra como "Lead". Si el teléfono ya está anotado en otro contacto, la app te avisa antes de guardar otro igual.
- **Moverlo de etapa:** desde su ficha, con los botones "Mover a…", vas avanzando: Lead → Contactado → Negociando. También podés marcarlo como perdido (pide confirmar) o reingresarlo después.
- **Convertirlo a cliente:** elegís uno de tus planes y la fecha de inicio de la membresía. La app te muestra antes cuántos cobros va a crear. Confirmás y el contacto pasa a "Cliente", con su primer cobro ya generado.
- **Cobrar:** en la pantalla "Cobros" ves todo lo pendiente, vencido, pagado y anulado, con el total. Cuando un cliente te paga, tocás "Registrar pago" y confirmás la fecha (no puede ser futura).
- **Anular con motivo:** si te equivocaste al registrar un cobro o un pago, nunca se borra: se anula, y tenés que escribir por qué. Podés deshacer una anulación si también fue un error.
- **Mandar el recordatorio por WhatsApp:** en un cobro pendiente o vencido, el botón "Recordar por WhatsApp" abre un chat con un mensaje ya escrito (nombre, monto y fecha límite). Vos decidís si lo mandás. Si el contacto no tiene teléfono, el botón aparece desactivado y te dice por qué.

## Qué necesita internet

Solo el recordatorio por WhatsApp (porque abre `wa.me`, que lo maneja tu navegador o la app de WhatsApp). Todo lo demás — contactos, pipeline, cobros, pagos, dashboard, respaldo — funciona sin conexión.

## Respaldo

La app guarda una copia de tus datos todos los días, en la carpeta que elegiste, con la fecha en el nombre. **Sin probar todavía** con una USB real conectada y desconectada entre sesiones, ni con una carpeta de nube. Si la app no pudo hacer la copia (por ejemplo, la carpeta no está conectada), te lo avisa con un aviso visible al abrir.

## Restaurar una copia

**Sin probar todavía de punta a punta** en esta pasada (ver el documento de entrega). Lo que dice el diseño: desde "Respaldo", elegís una copia de la lista o buscás un archivo con "Buscar otra copia…". Antes de reemplazar tus datos actuales, la app guarda una copia de cómo estaban, por si hace falta volver atrás. Te pide la contraseña o el código de recuperación de esa copia (no necesariamente la que usás hoy, si es una copia de otra instalación).

## Si perdés la contraseña

Usás el **código de recuperación** de 20 caracteres que anotaste al principio. Con eso podés entrar y crear una contraseña nueva. **Si perdés la contraseña Y el código de recuperación, no hay forma de recuperar tus datos — nadie puede, ni Master Solution.** Por eso conviene guardar el código en un lugar distinto de la computadora.

## Volver a una versión anterior

**Sin probar todavía con los pasos finales.** Hay un ensayo automático que no perdió datos probando esto, pero falta que alguien sin conocimientos de programación siga los pasos escritos sin ayuda, como pide el plan antes de publicarlos acá. Lo que se sabe hasta ahora: se reinstala la versión anterior y, desde "Respaldo", se restaura la copia que la app guardó automáticamente justo antes de actualizar. Lo que hayas registrado después de actualizar y antes de volver atrás se pierde.

## Si algo falla

La app guarda un registro técnico de errores inesperados en un archivo llamado `errores.log`, dentro de su carpeta de datos. Ese archivo **no tiene nombres, teléfonos, montos ni rutas de tus clientes** — solo el tipo de error y cuándo pasó. Si algo falla y necesitás soporte, podés mandar ese archivo sin preocuparte por la privacidad de tus clientes.

## Soporte

**Sin definir todavía.** Falta que Master Solution decida a quién le escribís, por qué medio y en cuánto tiempo te responden.

## Tus datos son tuyos

- CoachDesk no manda tus datos a ningún servidor. El archivo vive en tu computadora.
- Nadie en Master Solution puede ver los datos de tus clientes, salvo que vos les compartas el archivo para pedir ayuda.
- No escribas datos de salud de tus clientes en las notas de seguimiento: la ley costarricense los protege de forma especial y todavía no está resuelto cómo guardarlos con cuidado (lo vas a ver anotado en la propia app).

---

*Esta guía no reemplaza el soporte directo de Master Solution. Se actualiza cuando las secciones "sin probar todavía" se terminen de probar.*
