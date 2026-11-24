import type { Configuration } from 'electron-builder';
import { APP_ID, APP_NAME } from './src/shared/app-config';

const config: Configuration = {
  appId: APP_ID,
  productName: APP_NAME,
  directories: { output: 'dist' },
  files: [
    'out/**/*',
    'package.json',
    // De SQLite solo viaja el binario de Windows de 64 bits.
    '!node_modules/better-sqlite3/{deps,src}/**',
    '!node_modules/better-sqlite3/prebuilds/!(win32-x64.node)',
  ],
  // El binario de SQLite no puede ejecutarse dentro del paquete comprimido.
  asarUnpack: ['node_modules/better-sqlite3/prebuilds/**'],
  // Desde better-sqlite3 13 el binario ya viene listo: no hay que recompilarlo.
  npmRebuild: false,
  win: { target: 'nsis' },
  nsis: {
    oneClick: false,
    perMachine: false,
    // Desinstalar nunca borra los datos del coach.
    deleteAppDataOnUninstall: false,
  },
};

export default config;
