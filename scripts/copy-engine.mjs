import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const targetDir = path.join(projectRoot, 'public', 'engine');

const require = createRequire(import.meta.url);

let stockfishPkg;
try {
  stockfishPkg = require('stockfish');
} catch (err) {
  console.error('No se pudo cargar el paquete "stockfish". ¿Se instalaron las dependencias?', err);
  process.exit(1);
}

const findEngine = stockfishPkg?.findEngine;
if (typeof findEngine !== 'function') {
  console.error('stockfish.findEngine no está disponible. Exports:', Object.keys(stockfishPkg || {}));
  process.exit(1);
}

function resolveEngineDir(variant) {
  const engineInfo = findEngine(variant);
  if (!engineInfo) {
    console.error(`No se encontró el motor "${variant}" en stockfish.`);
    process.exit(1);
  }
  const enginePath = typeof engineInfo === 'string'
    ? engineInfo
    : (engineInfo.path || engineInfo.js || engineInfo.file || '');
  if (!enginePath || !fs.existsSync(enginePath)) {
    console.error(`La ruta devuelta por findEngine("${variant}") no existe:`, engineInfo);
    process.exit(1);
  }
  return fs.statSync(enginePath).isDirectory() ? enginePath : path.dirname(enginePath);
}

function copyVariant(variant, pattern, requireWasm) {
  const sourceDir = resolveEngineDir(variant);

  // Limpiar archivos previos de esta variante sin tocar stockfish-loader.js
  for (const existing of fs.readdirSync(targetDir)) {
    if (pattern.test(existing)) {
      fs.unlinkSync(path.join(targetDir, existing));
    }
  }

  const allFiles = fs.readdirSync(sourceDir);
  const matching = allFiles.filter((name) => pattern.test(name));

  if (matching.length === 0) {
    console.error(`No se encontraron archivos para "${variant}" en ${sourceDir}. Disponibles:`, allFiles);
    process.exit(1);
  }

  for (const name of matching) {
    const src = path.join(sourceDir, name);
    const dest = path.join(targetDir, name);
    if (fs.statSync(src).isFile()) {
      fs.copyFileSync(src, dest);
      console.log(`Copiado: ${name} -> public/engine/${name}`);
    }
  }

  const hasJs = matching.some((f) => f.endsWith('.js'));
  const hasWasm = matching.some((f) => f.endsWith('.wasm') || /\.wasm\.part/.test(f));

  if (!hasJs || (requireWasm && !hasWasm)) {
    console.error(`Faltan archivos esenciales para "${variant}" tras copiar:`, matching);
    process.exit(1);
  }

  return matching;
}

fs.mkdirSync(targetDir, { recursive: true });

const liteFiles = copyVariant('lite-single', /^stockfish-.*-lite-single/, true);
const asmFiles = copyVariant('asm', /^stockfish-.*-asm/, false);

console.log(`Motor listo en public/engine/ (${liteFiles.length + asmFiles.length} archivo(s) copiados).`);
