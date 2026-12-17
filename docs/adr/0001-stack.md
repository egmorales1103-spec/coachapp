# ADR 0001 — Stack de escritorio en lugar del stack por defecto

- **Estado:** aceptado por Gabriel Morales el 22 de noviembre de 2026
- **Tipo:** una vía (base de datos y lenguaje), por eso lleva ADR

## Contexto

El stack por defecto de Master Solution es TypeScript o FastAPI, Postgres, Next.js y hosting en la nube. El manual pide elegir por los requisitos no funcionales, y los de este proyecto lo descartan: la app debe funcionar **sin internet, sin servidor, sin cuentas y sin costo de infraestructura**, con los datos en la computadora del coach.

## Decisión

Electron + electron-vite + React + TypeScript estricto + better-sqlite3. Cumple así los criterios del manual:

| Criterio | Cómo queda |
|---|---|
| Requisitos no funcionales | Funciona sin internet. SQLite es relacional y tiene transacciones, lo que el manual pide cuando hay dinero |
| Lo que el equipo domina | **Punto débil:** el equipo usa FastAPI y Postgres. Se acepta por ser un proyecto interno y de aprendizaje; TypeScript y React sí están en el stack por defecto |
| Quién mantiene | Gabriel Morales, de momento. JS/TS es fácil de contratar en Costa Rica |
| Costo | Herramientas gratuitas (licencias MIT o Apache 2.0). El presupuesto es casi nulo; solo tendría costo firmar el instalador (D17) |
| Reversibilidad | Baja en la base de datos; alta en la interfaz |
| Madurez | Paquetes publicados entre octubre y noviembre de 2026 |

**Reglas de seguridad de Electron.** La interfaz no toca la base ni el disco: pide cada acción al proceso principal por un canal tipado (`contextIsolation` y `sandbox` activos). El proceso principal valida todo, porque hace el papel del servidor. Solo puede abrir enlaces de WhatsApp.

**Herramientas de desarrollo.** No viajan dentro de la app y son de dos vías. El manual exige pruebas, lint y formato.

| Herramienta | Para qué | Por qué esta |
|---|---|---|
| Vitest | Pruebas | Comparte la configuración de Vite |
| Biome | Lint y formato | Un paquete en lugar de tres. ESLint necesitaría typescript-eslint, que hoy no admite TypeScript 7 (acepta menos de 6.1) |
| electron-builder | Instalador de Windows | Paquete activo y documentado |
| @vitejs/plugin-react y tipos | Compilar React y tipar SQLite | Requeridos por el stack |

Versiones de partida, que se fijan exactas en la etapa 3: Electron 45.4.1, electron-vite 6.0.0, Vite 8.3.8, React 19.3.1, TypeScript 7.0.2, better-sqlite3 13.2.0, Vitest 5.1.1, Biome 2.6.8, electron-builder 26.18.0. Node local: 24.14.0.

**Spike S1 (etapa 3, máximo un día).** Comprobar que better-sqlite3 13 carga dentro de Electron 45, en las pruebas y en la app instalada. Desde la versión 13 el mismo binario debería servir en Node y en Electron, y trae el de Windows. También revisar los tipos: el paquete publicado es 9.6.0, muy atrás de la 13.

**Resultado de S1 (22 de noviembre de 2026): pasa.** El mismo binario funciona en las pruebas con Node 24, en Electron 45 y en la app empaquetada, sin recompilar ni instalar Visual Studio. Condición: `ignore-scripts=true` en `.npmrc`; sin eso, `npm ci` intenta compilarlo y falla. Los tipos 9.6.0 compilan con lo usado hasta ahora.

**Vulnerabilidades.** `npm audit` no reporta ninguna en lo que viaja en la app. Hay 6 moderadas en electron-builder, por una dependencia (minimatch, denegación de servicio). Se aceptan porque solo corre al generar el instalador; la corrección que propone npm es bajar a una versión anterior.

**Revisión del 17 de diciembre de 2026.** `npm audit --omit=dev` sigue sin reportar nada. En las herramientas había 14: `npm audit fix` actualizó `cross-spawn` a 7.1.2 (crítica, resuelta) y `tar` a 7.5.24. Quedan 13: 12 moderadas, cuya única corrección propuesta es bajar `electron-builder` a 26.0.20, y 1 alta en `tar`, porque la versión corregida es de la serie 8 y `electron-builder` pide la 7. Se aceptan porque solo corren al generar el instalador, sobre archivos de las propias dependencias; se revisan al actualizar `electron-builder`.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| Next.js + Postgres + hosting | Exige servidor, cuentas, internet y costo mensual |
| Tauri + SQLite | Instalador más liviano, pero el backend se escribe en Rust, que nadie del equipo domina |
| PWA con almacenamiento del navegador | El navegador puede borrar los datos y no da un archivo propio para respaldar |
| `node:sqlite` (incluido en Node) | Ahorra una dependencia, pero no cifra y cerraría el camino del [ADR 0002](0002-proteccion-de-datos.md) |

No se usó matriz ponderada: el manual la pide cuando hay dos o tres opciones reales, y las restricciones dejan una.

## Consecuencias

- Se gana funcionamiento sin internet, costo cero y datos bajo control del coach.
- El instalador será pesado, porque Electron incluye un navegador completo.
- No hay actualizaciones centrales: cada versión debe migrar la base del coach sin ayuda, con copia previa.
- Electron saca versiones mayores seguido (44 en agosto y 45 en octubre de 2026): hay que actualizarlo por seguridad.
- Sin servidor no hay alertas de errores: el registro es local.
