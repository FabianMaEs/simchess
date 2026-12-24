# simchess

Ajedrez local sin distracciones como PWA, con Stockfish ejecutándose en el navegador.

Demo: https://fabianmaes.github.io/simchess/

## Stack

- **Tablero:** `chessground`
- **Reglas:** `chess.js`
- **Motor:** `stockfish` (`lite-single` WASM con fallback automático a `asm.js`)
- **Build / PWA:** Vite, TypeScript, `vite-plugin-pwa`

## Comandos

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
npm run preview
npm run deploy
```

`npm install` copia los archivos de Stockfish a `public/engine/` mediante `scripts/copy-engine.mjs`.
`npm run deploy` compila `dist/` y publica el resultado en la rama `gh-pages` por HTTPS usando `gh auth git-credential`.
