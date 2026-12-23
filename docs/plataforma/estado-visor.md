# Estado del visor 3D

- **Hecho:** motor three.js (`src/body/engine`), lógica pura (`src/body/logic`), `BodyViewer`, `ExerciseViewer` y laboratorio (`npm run lab:visor`).
- **Sigue:** mapa plano 2D generado del modelo, pruebas, service worker, CSP de Electron, mediciones y unir los modelos definitivos.
- **Manifiesto acordado:** `src/body-assets/manifest.json`, versión 1, con `body.{high,medium,low} = {file, triangles, bytes}` y `exercises[id] = {file, duration, ready, keyPoses, view, equipment[]}`. Los modelos van en `body-*.glb`, `equipment.glb` y `exercises/<id>.glb`. Mientras no estén, el visor muestra la vista plana.
