export interface ParsedBestMove {
  bestMove: string | null;
  ponder: string | null;
}

export interface GoOptions {
  depth?: number;
  moveTimeMs?: number;
}

const UCI_MOVE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/i;

export function isUciMove(token: string): boolean {
  return UCI_MOVE_RE.test(token.trim());
}

export function cmdUci(): string {
  return 'uci';
}

export function cmdIsReady(): string {
  return 'isready';
}

export function cmdUciNewGame(): string {
  return 'ucinewgame';
}

export function cmdStop(): string {
  return 'stop';
}

export function cmdQuit(): string {
  return 'quit';
}

export function cmdSetOption(name: string, value: string | number | boolean): string {
  return `setoption name ${name} value ${value}`;
}

export function cmdSetSkillLevel(level: number): string {
  const clamped = Math.max(0, Math.min(20, Math.round(level)));
  return cmdSetOption('Skill Level', clamped);
}

export function cmdPositionFen(fen: string): string {
  return `position fen ${fen.trim()}`;
}

export function cmdGo(options: GoOptions): string {
  const parts: string[] = ['go'];

  if (typeof options.depth === 'number' && Number.isFinite(options.depth)) {
    parts.push('depth', String(Math.max(1, Math.round(options.depth))));
  }

  if (typeof options.moveTimeMs === 'number' && Number.isFinite(options.moveTimeMs)) {
    parts.push('movetime', String(Math.max(1, Math.round(options.moveTimeMs))));
  }

  return parts.join(' ');
}

export function parseBestMoveLine(line: string): ParsedBestMove | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('bestmove ')) {
    return null;
  }

  const tokens = trimmed.split(/\s+/);
  const rawBest = tokens[1] ?? '';
  const bestMove =
    rawBest === '(none)' || rawBest === '0000' || !isUciMove(rawBest)
      ? null
      : rawBest.toLowerCase();

  let ponder: string | null = null;
  const ponderIdx = tokens.indexOf('ponder');
  if (ponderIdx !== -1 && ponderIdx + 1 < tokens.length) {
    const rawPonder = tokens[ponderIdx + 1];
    if (isUciMove(rawPonder)) {
      ponder = rawPonder.toLowerCase();
    }
  }

  return { bestMove, ponder };
}
