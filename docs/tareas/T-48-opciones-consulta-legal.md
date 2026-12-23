# T-48 — Opciones y preguntas para la consulta legal (D32, Ley 8968)

Estado: **preparación para la consulta con un abogado. No se implementa nada todavía.** Esto no es una ficha de tarea técnica: es el insumo para que Gabriel (o Master Solution) hable con un abogado antes de aprobar D32. Mientras D32 no esté resuelta, T-48 no se toca (regla del plan).

## Por qué hace falta

La Ley 8968 de Costa Rica (Protección de la Persona frente al tratamiento de sus datos personales) exige, entre otras cosas: pedir solo los datos necesarios, informar a la persona y obtener su consentimiento, y permitirle consultar, corregir y borrar sus datos. El artículo 9 trata los datos sensibles (salud incluida) con una protección más estricta, donde el consentimiento no alcanza por sí solo.

CoachDesk guarda nombre, teléfono, etapa comercial, planes, cobros y pagos de las personas que un coach atiende. No pide datos de salud (el MVP lo evita a propósito: T-12/T-15 avisan que no se escriban en las notas), pero el coach podría escribirlos igual en un campo de texto libre, y nada en la app lo revisa.

## Lo que ya está decidido o construido (contexto para el abogado)

- **Nada se borra físicamente hoy.** Lo equivocado se anula con motivo (D27, D28); un contacto "perdido" o "ex cliente" sigue en la base. Esto es una regla de negocio para no perder el historial de cobros.
- **Los respaldos guardan copias de los datos** en la carpeta que el coach elija (USB, disco, nube). Pueden existir varias copias con datos de una persona al mismo tiempo (D30).
- **No hay servidor ni nube propia.** Los datos viven solo en la computadora del coach y en sus respaldos; Master Solution no los recibe ni los almacena.
- **El coach es quien tiene la relación directa** con sus clientes (leads, contactos, etc.), no Master Solution.

## Preguntas para el abogado

1. **¿A quién le aplica la ley en este caso?** ¿Al coach (que recolecta y usa los datos de sus clientes) o también a Master Solution (que construye y vende el software, pero no accede a los datos)? ¿Cambia si Master Solution da soporte y en algún momento ve el archivo de datos del coach (por ejemplo, para resolver un error)?
2. **¿Cómo se informa y se obtiene el consentimiento?** ¿Alcanza con un texto en papel o verbal que el coach le muestra a su cliente, o tiene que quedar un registro (firma, checkbox, fecha)? Si tiene que quedar registro, ¿dónde se guarda: en la app, en papel, en otro lado?
3. **¿Cómo se cumple "corregir y borrar" si la regla de negocio dice que nada se borra físicamente (D11)?** Opciones a evaluar con el abogado:
   - a) Anonimizar el nombre y el teléfono de la persona, pero conservar los montos y fechas de los cobros (para no perder el historial contable).
   - b) Borrar físicamente el registro completo, aceptando que se pierde el historial de esa persona en reportes y dashboard.
   - c) Alguna combinación según el tipo de dato (identificatorios vs. financieros).
   - ¿Cuál de estas (u otra) cumple la ley sin violar otras obligaciones (por ejemplo, contables o fiscales, si existieran)?
4. **¿Qué pasa con los respaldos?** Si una persona pide que se borren sus datos, ¿hay que borrarlos también de todas las copias de respaldo (que pueden estar en una USB desconectada, o en la nube del coach)? ¿O alcanza con que la base "viva" los corrija/borre y los respaldos viejos se vayan descartando con el tiempo (D30 ya los rota)?
5. **Datos de salud (artículo 9).** Hoy la app no pide ningún campo de salud, pero el coach podría escribir algo así en una nota de seguimiento libre. ¿Alcanza con advertir en pantalla que no se escriba (ya existe, T-15), o hace falta algo más (por ejemplo, detectar y bloquear ciertas palabras, o un consentimiento aparte si el coach decide escribirlo igual)?
6. **¿Hace falta un aviso de privacidad o política escrita** que Master Solution le entregue al coach, para que el coach a su vez se la muestre a sus clientes? ¿Quién la redacta y la mantiene al día?

## Lo que se pide al abogado como entregable

- Una respuesta corta a cada pregunta (sí/no/depende, con la razón).
- Si hace falta un texto de consentimiento o aviso de privacidad, un modelo o plantilla que Master Solution pueda adaptar.
- Una lista de lo mínimo exigible antes de que un coach real use la app con datos de clientes reales, ordenada por riesgo.

## Qué no se hace hasta tener la respuesta

- No se implementa ninguna función de "borrar datos de una persona" (eso es T-48 en el plan, después de D32).
- No se cambia la regla de que nada se borra físicamente (D11) sin que el abogado confirme que alguna de las opciones del punto 3 cumple la ley.
- No se entrega la app a un coach real con datos de clientes reales (ficha de arranque: el cifrado y D32 son condición antes de eso).
