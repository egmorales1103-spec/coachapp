import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const electronViteCli = fileURLToPath(
  new URL('../node_modules/electron-vite/bin/electron-vite.js', import.meta.url),
);

const devServer = spawn(process.execPath, [electronViteCli, 'dev'], {
  stdio: 'inherit',
  env: { ...process.env, COACHDESK_DATOS_FICTICIOS: '1' },
});

devServer.on('error', (error) => {
  console.error(`No se pudo iniciar electron-vite: ${error.message}`);
  process.exit(1);
});

devServer.on('exit', (code, signal) => {
  process.exit(code ?? (signal === null ? 0 : 1));
});
