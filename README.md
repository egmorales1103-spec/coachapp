# CoachDesk (nombre provisional)

App de escritorio para Windows con la que un entrenador personal maneja contactos, membresías y cobros. Funciona sin internet, sin servidor y sin cuentas.

## Correr el proyecto

Necesitás Windows, [Node.js 24](https://nodejs.org) y git. No hace falta Visual Studio: SQLite ya viene compilado.

```powershell
npm ci
npm run dev
```

La primera vez, Electron descarga su ejecutable y tarda un poco más.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Abre la app en modo desarrollo |
| `npm test` | Corre las pruebas |
| `npm run lint` | Revisa estilo y errores comunes (`npm run format` los corrige) |
| `npm run verificar` | Tipos, lint, pruebas y build: lo mismo que la integración continua |
| `npm run instalador` | Genera el instalador de Windows en `dist/` |

## Dónde están los datos

| Entorno | Carpeta |
|---|---|
| Desarrollo | `%APPDATA%\coachapp-dev` |
| App instalada | `%APPDATA%\coachapp` |

Nunca uses datos reales en desarrollo.

## Documentos

- [Ficha de arranque](docs/ficha_arranque.md): alcance, flujos y reglas
- [Diagrama de flujo](docs/diagrama_flujo_app.html): se abre en el navegador
- [Decisiones](docs/adr/): por qué se eligió cada cosa
- [CLAUDE.md](CLAUDE.md): reglas para trabajar con agentes
