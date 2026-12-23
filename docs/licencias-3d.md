# Licencias de los recursos 3D

Revisión hecha el **23 de diciembre de 2026** en la fuente oficial de cada recurso. Regla: solo entra lo que permita uso comercial y redistribución dentro de la app y, a igual calidad, lo que no obligue a compartir igual.

## Lo que sí usa la app

### BodyParts3D, versión 3.0 (15 sep 2011)

- **Qué aporta:** toda la anatomía: músculos, huesos, tendones y piel de cabeza, manos y pies.
- **Licencia:** Creative Commons Atribución 4.0 Internacional (CC BY 4.0). No obliga a compartir igual.
- **Dónde se leyó:** <https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html> (texto actualizado el 27 feb 2025) y el README de la versión usada, <https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/README_e.html>.
- **Texto clave del README:** permite adaptar «for any purpose, including commercially».
- **Archivo:** `BodyParts3D_3.0_obj_95.zip`, en <https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/>.
- **Por qué la 3.0 y no la 4.0:** la 3.0 publica las mallas con 95 % de reducción, unas cinco veces más detalle que las de 99 %, y se le ven las fibras. Además trae el dorsal ancho y el recto abdominal, que no aparecen en la lista de la 4.0.

**Atribución que hay que mostrar en la app** (pantalla «Acerca de» o créditos):

> BodyParts3D, Copyright© The Database Center for Life Science, licensed under CC BY 4.0. <https://creativecommons.org/licenses/by/4.0/>. Modelo modificado: se simplificó, separó, coloreó, neutralizó y preparó para animación.

La licencia exige tres cosas: dar crédito, enlazar la licencia e indicar que hubo cambios. La frase de arriba cumple las tres. No se puede sugerir que el titular respalda la app, ni impedir con términos legales o medidas técnicas que otros hagan lo que la licencia permite con el material.

### Equipo, movimientos y rig

Hechos para este proyecto con los scripts de `tools/3d/`. No usan recursos de terceros.

### Código que dibuja el cuerpo

three.js y el decodificador de meshoptimizer viajan en las dos apps con licencia MIT, que exige conservar su aviso. Los avisos de todos los componentes incluidos se ven en «Créditos» > «Licencias de terceros». Los arma `tools/licenses`, y la compilación falla si entra un paquete sin su licencia.

## Lo que se revisó y no se usa

| Recurso | Licencia | Por qué queda fuera |
|---|---|---|
| [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy) | CC BY-SA 4.0; lo que publiquen desde 2027 será CC BY-NC-SA 4.0 | Obliga a compartir igual. Su [documento de licencias](https://docs.google.com/document/d/1peWW_7IiVgTTAwcI_auv38YSJ6qGWRuTMxzzhkRpXIk/) sostiene que integrar el modelo en una app exige publicar también el código de esa app; la alternativa es una licencia comercial anual pagada. Además incluye piezas de referencia no comerciales: oído interno (Universidad de Dundee, CC BY-NC-SA 4.0) y riñón (Lissie Cowley, CC BY-NC 4.0). No se bajó ningún modelo suyo. |
| [MakeHuman](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.ASSETS.md) | CC0 1.0 para los recursos | La licencia sirve, pero no hizo falta: la piel de BodyParts3D es del mismo cuerpo y calza con sus músculos. |
| [Base de movimiento de CMU](http://mocap.cs.cmu.edu) | Sin verificar | El sitio no respondió el 23 dic 2026, así que no se pudo leer su licencia. No se usó ni se descargó nada. |

Z-Anatomy confirma en su [guía de uso](https://docs.google.com/document/d/1vEr0rKQdBe8EoU-WrbZ06LeP9Zig0FhvkxwH-zSGHoM/) que el BodyParts3D original se puede usar comercialmente sin permiso suyo, con el crédito que pide su licencia.

## Herramientas

Solo se usan para generar los archivos; no viajan en la app.

| Herramienta | Licencia |
|---|---|
| Blender como módulo de Python (`bpy`) | GPL. Cubre el programa, no los modelos que produce. |
| glTF-Transform, meshoptimizer, three.js (three.js y el decodificador de meshoptimizer sí viajan en la app) | MIT |
| sharp y libvips (comprimen las texturas a WebP) | sharp: Apache 2.0. libvips: LGPL 3.0 o posterior. Solo se usan en desarrollo; ninguna app las incluye. |
| NumPy, SciPy, scikit-image, trimesh, Embree, Pillow | Permisivas (BSD, MIT, Apache 2.0, HPND) |

Las descargas viven en `.cache-3d/`, que git ignora.
