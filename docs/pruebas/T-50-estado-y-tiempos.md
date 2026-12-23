# T-50 — Qué se hizo, dónde quedó y por qué tardó (20 dic 2026)

**Estado:** detenida por pedido de Gabriel. El ensayo automático terminó; la verificación independiente se interrumpió y la prueba manual no se hizo.

## Qué se hizo

| Hora (aprox.) | Quién | Qué |
|---|---|---|
| 12:41 – 13:00 | Implementador | Preparó la carpeta, escribió la migración 5 de ensayo (la que funciona y la que falla) y generó los instaladores `0.1.2-ensayo.1` y `.2` |
| 13:00 – 13:40 | Implementador | Ensayo automático: los pasos 0 a 14, los casos de dato inválido y falla, la evidencia y la guía para el coach |
| 13:42 – 13:55 | Verificador | Empezó a repetir el recorrido. Se detuvo sin entregar resultados |

## Resultado del ensayo automático

- **No se perdieron datos.** Los totales de control de los pasos 2, 11 y 14 son iguales; el del paso 4 también, salvo la versión de la base y la columna de ensayo.
- **Sin verificar:** quedarse sin espacio en disco y trabajar sin internet (piden administrador).
- **Cuatro fallas menores, sin confirmar por el verificador:**
  1. Cada actualización fallida suma una copia previa completa y nada las borra.
  2. Cortar durante la copia previa deja un `.bak.parcial` para siempre.
  3. El mensaje con `datos.db` bloqueado no dice que otro programa lo tiene abierto.
  4. Una copia elegida con «Buscar otra copia…» aparece con «Fecha desconocida».
- **Incidente:** un diálogo de carpeta guardó una copia con datos ficticios cifrados en `C:\Users\egmor`. Se movió a la carpeta temporal de la prueba. No quedó nada en la carpeta de usuario.

El detalle está en [la evidencia](T-50-actualizacion-y-vuelta-atras.md) y los pasos para el coach en [la guía](../guia/volver-a-la-version-anterior.md).

## Por qué tardó

Cerca de 1 hora y cuarto: unos 60 minutos el implementador y 13 el verificador antes de detenerlo.

1. **La app ya no se puede automatizar como antes.** Desde T-65 no acepta depuración ni modo Node, así que Playwright no se puede conectar. Cada pantalla se manejó como lo haría una persona, con la Automatización de UI de Windows y el teclado.
2. **Los diálogos de Windows son frágiles.** Hubo teclas perdidas al escribir, un aviso de «Location is not available» y el diálogo que terminó guardando en la carpeta equivocada. Cada uno obligó a corregir el guion y repetir.
3. **El alcance es grande.** Tres instaladores, 15 pasos y varios casos de falla, incluido cortar la app durante la migración con una base de 300 000 contactos.
4. **La verificación independiente repite el recorrido desde cero**, con su propio guion. Por diseño, suma un tiempo parecido.
5. **Faltó avisar.** Al lanzar el ensayo no se dijo cuánto podía tardar ni se dieron avances intermedios.

## Para la próxima vez

- Decir la duración estimada antes de empezar y preguntar si se quiere el recorrido completo o uno corto.
- Recorrido corto posible: pasos 0 a 11 y la actualización que falla, sin los casos de corte ni de archivo bloqueado. Las pruebas automáticas del repo cubren parte de esos casos.
- Para el verificador: pedirle solo intentar perder datos, no repetir los 15 pasos.

## Dónde quedó todo

- Rama local `docs/ensayo-vuelta-atras` (`C:\dev\coachapp-t50-docs`): evidencia, guía y este documento. Sin subir.
- Rama local `ensayo/t-50-migracion-5` (`C:\dev\coachapp-t50`): migración de ensayo. No se sube nunca.
- Instaladores en `C:\dev\coachapp-instaladores\0.1.2-ensayo.1\` y `0.1.2-ensayo.2\`. No instalar sobre datos que importen.
- Guiones y perfiles de prueba en la carpeta temporal de la sesión; pueden desaparecer.
