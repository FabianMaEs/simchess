import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const distDir = path.join(projectRoot, 'dist');
const indexPath = path.join(distDir, 'index.html');
const REPO_URL = 'https://github.com/FabianMaEs/simchess.git';

if (!fs.existsSync(indexPath)) {
  console.error('No existe dist/index.html. Ejecuta "npm run build" primero.');
  process.exit(1);
}

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'simchess-gh-pages-'));

function runGit(args) {
  execFileSync('git', args, {
    cwd: tempDir,
    stdio: 'inherit',
  });
}

try {
  fs.cpSync(distDir, tempDir, { recursive: true });
  fs.writeFileSync(path.join(tempDir, '.nojekyll'), '', 'utf8');

  runGit(['init', '-b', 'gh-pages']);
  runGit(['add', '-A']);
  runGit(['commit', '-m', 'Deploy to GitHub Pages']);
  runGit([
    '-c',
    'credential.helper=!gh auth git-credential',
    'push',
    '--force',
    REPO_URL,
    'HEAD:gh-pages',
  ]);
  console.log('Despliegue completado en rama gh-pages.');
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}
