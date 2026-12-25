#!/usr/bin/env node
import { buildSync } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

console.log('[build-electron-vault] Building runtime vault bundle...');
buildSync({
  entryPoints: [path.join(ROOT_DIR, 'src/utils/electronVaultRuntime.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: path.join(ROOT_DIR, 'electron/vaultRuntime.cjs'),
  logLevel: 'silent',
});
console.log('[build-electron-vault] Runtime vault bundle ready.');
process.exit(0);
