import { readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import type { Plugin } from 'vite';

const MODULES_FOLDER = `${sep}node_modules${sep}`;
const MODULE_ID = 'virtual:third-party-licenses';
const RESOLVED_ID = `\0${MODULE_ID}`;
const SEPARATOR = `\n\n${'-'.repeat(48)}\n\n`;

interface Component {
  name: string;
  file: string;
}

const inPackage = (name: string, file = 'LICENSE'): Component => ({
  name,
  file: join('node_modules', name, file),
});

const PACKAGES: readonly Component[] = [
  inPackage('react'),
  inPackage('react-dom'),
  inPackage('scheduler'),
  inPackage('three'),
  inPackage('meshoptimizer', 'LICENSE.md'),
];
const ASSETS_FOLDER = join('src', 'renderer', 'src', 'assets');
const ASSETS: readonly Component[] = [
  { name: 'Inter', file: join(ASSETS_FOLDER, 'fonts', 'LICENSE') },
  { name: 'Lucide', file: join(ASSETS_FOLDER, 'icons', 'LICENSE') },
];

export const licensesText = (projectRoot: string): string =>
  [...PACKAGES, ...ASSETS]
    .map(({ name, file }) => `${name}\n\n${readFileSync(join(projectRoot, file), 'utf8').trim()}`)
    .join(SEPARATOR);

export function packageOf(moduleId: string): string | null {
  const path = moduleId.split(/[/\\]/).join(sep);
  const start = path.lastIndexOf(MODULES_FOLDER);
  if (start < 0) return null;
  const [scope = '', name = ''] = path.slice(start + MODULES_FOLDER.length).split(sep);
  return scope.startsWith('@') ? `${scope}/${name}` : scope;
}

export function findUnlicensed(moduleIds: Iterable<string>): string[] {
  const known = new Set(PACKAGES.map(({ name }) => name));
  const used = new Set([...moduleIds].map(packageOf).filter((name) => name !== null));
  return [...used].filter((name) => !known.has(name)).sort();
}

export function thirdPartyLicenses(projectRoot: string): Plugin {
  return {
    name: 'third-party-licenses',
    resolveId: (id) => (id === MODULE_ID ? RESOLVED_ID : null),
    load: (id) =>
      id === RESOLVED_ID ? `export default ${JSON.stringify(licensesText(projectRoot))};` : null,
    generateBundle(_options, bundle) {
      const moduleIds = Object.values(bundle).flatMap((output) =>
        output.type === 'chunk' ? Object.keys(output.modules) : [],
      );
      const missing = findUnlicensed(moduleIds);
      if (missing.length > 0) {
        throw new Error(`Falta la licencia de ${missing.join(', ')} en tools/licenses`);
      }
    },
  };
}
