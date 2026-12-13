import type { Configuration } from 'electron-builder';
import { APP_ID, APP_NAME } from './src/shared/app-config';

const config: Configuration = {
  appId: APP_ID,
  productName: APP_NAME,
  directories: { output: 'dist' },
  files: [
    'out/**/*',
    'package.json',
    '!node_modules/better-sqlite3-multiple-ciphers/{deps,src}/**',
    '!node_modules/better-sqlite3-multiple-ciphers/prebuilds/!(win32-x64.node)',
  ],
  asarUnpack: ['node_modules/better-sqlite3-multiple-ciphers/prebuilds/**'],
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
