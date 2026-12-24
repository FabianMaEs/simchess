import type { EngineScore, MoveAnalysis, MoveQuality, Side } from '../contracts';
import { isUciMove } from './uci';

export interface ParsedUciInfo {
  depth: number;
  score: EngineScore;
  pvFirstMove: string | null;
}

const MATE_EFFECTIVE_CP = 10000;
const LICHESS_CP_COEFF = -0.00368208;

/**
 * Normalizes a numeric score value from `sideToMove` perspective to White's perspective,
 * avoiding negative zero (-0).
 */
function normalizeToWhite(value: number, sideToMove: Side): number {
  const signed = sideToMove === 'b' ? -value : value;
  return signed === 0 ? 0 : signed;
}

/**
 * Parses a UCI `info` line emitted by Stockfish.
 *
 * Returns `null` when the line is not an `info` line, lacks depth/score,
 * is a secondary MultiPV line (> 1), or carries `lowerbound`/`upperbound` flags.
 *
 * Scores are ALWAYS normalized to White's perspective.
 */
export function parseUciInfoLine(line: string, sideToMove: Side): ParsedUciInfo | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('info ')) {
    return null;
  }

  const tokens = trimmed.split(/\s+/);
  let depth: number | null = null;
  let score: EngineScore | null = null;
  let pvFirstMove: string | null = null;

  for (let i = 1; i < tokens.length; i += 1) {
    const token = tokens[i];

    if (token === 'depth' && i + 1 < tokens.length) {
      const parsed = Number.parseInt(tokens[i + 1], 10);
      if (Number.isFinite(parsed)) {
        depth = parsed;
      }
      i += 1;
      continue;
    }

    if (token === 'multipv' && i + 1 < tokens.length) {
      const multipv = Number.parseInt(tokens[i + 1], 10);
      if (Number.isFinite(multipv) && multipv > 1) {
        return null;
      }
      i += 1;
      continue;
    }

    if (token === 'score' && i + 2 < tokens.length) {
      const kind = tokens[i + 1];
      const rawValue = Number.parseInt(tokens[i + 2], 10);
      const nextToken = tokens[i + 3];

      // Skip bound scores so they never overwrite exact evaluations.
      if (nextToken === 'lowerbound' || nextToken === 'upperbound') {
        return null;
      }

      if (Number.isFinite(rawValue)) {
        if (kind === 'cp') {
          score = { cp: normalizeToWhite(rawValue, sideToMove), mate: null };
        } else if (kind === 'mate') {
          score = { cp: null, mate: normalizeToWhite(rawValue, sideToMove) };
        }
      }

      i += 2;
      continue;
    }

    if (token === 'pv') {
      const candidate = tokens[i + 1];
      if (candidate && isUciMove(candidate)) {
        pvFirstMove = candidate.toLowerCase();
      }
      break;
    }
  }

  if (depth === null || score === null) {
    return null;
  }

  return { depth, score, pvFirstMove };
}

/**
 * Converts a White-perspective EngineScore into White's win probability (0..100)
 * using the Lichess logistic curve.
 */
export function scoreToWinProbability(score: EngineScore): number {
  if (score.mate !== null) {
    if (score.mate > 0) return 100;
    if (score.mate < 0) return 0;
    return 50;
  }

  const cp = score.cp ?? 0;
  const prob = 50 + 50 * (2 / (1 + Math.exp(LICHESS_CP_COEFF * cp)) - 1);
  return Math.max(0, Math.min(100, prob));
}

/**
 * Formats a White-perspective EngineScore for display (e.g. '+1.4', '-0.8', '0.0', 'M3', '-M2').
 */
export function formatScore(score: EngineScore): string {
  if (score.mate !== null) {
    if (score.mate > 0) return `M${score.mate}`;
    if (score.mate < 0) return `-M${Math.abs(score.mate)}`;
    return 'M0';
  }

  const cp = score.cp ?? 0;
  const pawns = cp / 100;
  if (Math.abs(pawns) < 0.05) {
    return '0.0';
  }

  return pawns > 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}

function toEffectiveCp(score: EngineScore): number {
  if (score.mate !== null) {
    if (score.mate > 0) return MATE_EFFECTIVE_CP;
    if (score.mate < 0) return -MATE_EFFECTIVE_CP;
    return 0;
  }

  return score.cp ?? 0;
}

/**
 * Classifies a player's move based on centipawn loss from the player's perspective.
 */
export function classifyMove(
  scoreBefore: EngineScore,
  scoreAfter: EngineScore,
  playerColor: Side,
  playedUci: string,
  bestMoveUci: string | null,
): MoveAnalysis {
  const perspective = playerColor === 'w' ? 1 : -1;
  const beforeForPlayer = toEffectiveCp(scoreBefore) * perspective;
  const afterForPlayer = toEffectiveCp(scoreAfter) * perspective;
  const cpLoss = Math.max(0, Math.round(beforeForPlayer - afterForPlayer));

  const normalizedPlayed = playedUci.trim().toLowerCase();
  const normalizedBest = bestMoveUci ? bestMoveUci.trim().toLowerCase() : null;
  const isBestMove = normalizedBest !== null && normalizedPlayed === normalizedBest;

  let quality: MoveQuality;
  if (isBestMove || cpLoss <= 15) {
    quality = 'best';
  } else if (cpLoss <= 50) {
    quality = 'good';
  } else if (cpLoss <= 110) {
    quality = 'inaccuracy';
  } else if (cpLoss <= 230) {
    quality = 'mistake';
  } else {
    quality = 'blunder';
  }

  return {
    scoreBefore,
    scoreAfter,
    bestMoveUci: normalizedBest,
    cpLoss,
    quality,
  };
}
