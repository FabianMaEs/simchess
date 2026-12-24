import type {
  ActiveGameSnapshot,
  ChessStats,
  ColorChoice,
  Difficulty,
  EngineScore,
  GameEndReason,
  GameOutcome,
  GameRecord,
  MoveAnalysis,
  MoveQuality,
  RecordedMove,
  Side,
} from '../contracts';

export const ACTIVE_GAME_KEY = 'chess_active_game_v1';
export const HISTORY_KEY = 'chess_history_v1';
export const STATS_KEY = 'chess_stats_v1';
export const ASSISTS_KEY = 'chess_assists_v1';

const GAME_END_REASONS: readonly GameEndReason[] = [
  'checkmate',
  'stalemate',
  'insufficient_material',
  'threefold_repetition',
  'fifty_move_rule',
  'resignation',
  'draw_agreement',
];

const SIDES: readonly Side[] = ['w', 'b'];
const COLOR_CHOICES: readonly ColorChoice[] = ['white', 'black', 'random'];
const DIFFICULTIES: readonly Difficulty[] = ['beginner', 'club', 'strong'];
const OUTCOMES: readonly GameOutcome[] = ['win', 'loss', 'draw'];
const MOVE_QUALITIES: readonly MoveQuality[] = ['best', 'good', 'inaccuracy', 'mistake', 'blunder'];

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

function isValidSide(value: unknown): value is Side {
  return typeof value === 'string' && SIDES.includes(value as Side);
}

function isValidColorChoice(value: unknown): value is ColorChoice {
  return typeof value === 'string' && COLOR_CHOICES.includes(value as ColorChoice);
}

function isValidDifficulty(value: unknown): value is Difficulty {
  return typeof value === 'string' && DIFFICULTIES.includes(value as Difficulty);
}

function isValidOutcome(value: unknown): value is GameOutcome {
  return typeof value === 'string' && OUTCOMES.includes(value as GameOutcome);
}

function isValidReason(value: unknown): value is GameEndReason {
  return typeof value === 'string' && GAME_END_REASONS.includes(value as GameEndReason);
}

function isValidMoveQuality(value: unknown): value is MoveQuality {
  return typeof value === 'string' && MOVE_QUALITIES.includes(value as MoveQuality);
}

function isValidScore(value: unknown): value is EngineScore {
  return isRecord(value) && isNullableFiniteNumber(value.cp) && isNullableFiniteNumber(value.mate);
}

function isValidMoveAnalysis(value: unknown): value is MoveAnalysis {
  return (
    isRecord(value) &&
    isValidScore(value.scoreBefore) &&
    isValidScore(value.scoreAfter) &&
    (value.bestMoveUci === null || typeof value.bestMoveUci === 'string') &&
    isFiniteNumber(value.cpLoss) &&
    isValidMoveQuality(value.quality)
  );
}

function isValidRecordedMove(value: unknown): value is RecordedMove {
  if (!isRecord(value)) return false;
  if (
    !isFiniteNumber(value.ply) ||
    !isValidSide(value.side) ||
    typeof value.san !== 'string' ||
    typeof value.uci !== 'string' ||
    typeof value.fenAfter !== 'string' ||
    !isFiniteNumber(value.timestamp)
  ) {
    return false;
  }
  if (value.analysis !== undefined && !isValidMoveAnalysis(value.analysis)) {
    return false;
  }
  return true;
}

function isValidActiveGameSnapshot(value: unknown): value is ActiveGameSnapshot {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    isFiniteNumber(value.startedAt) &&
    isFiniteNumber(value.updatedAt) &&
    isValidSide(value.playerColor) &&
    isValidColorChoice(value.colorChoice) &&
    isValidDifficulty(value.difficulty) &&
    typeof value.fen === 'string' &&
    Array.isArray(value.moves) &&
    value.moves.every(isValidRecordedMove) &&
    isValidScore(value.lastScore) &&
    isFiniteNumber(value.hintsUsed)
  );
}

function isValidGameRecord(value: unknown): value is GameRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    isFiniteNumber(value.startedAt) &&
    isFiniteNumber(value.finishedAt) &&
    isValidSide(value.playerColor) &&
    isValidDifficulty(value.difficulty) &&
    isValidOutcome(value.outcome) &&
    isValidReason(value.reason) &&
    isFiniteNumber(value.moveCount) &&
    Array.isArray(value.moves) &&
    value.moves.every(isValidRecordedMove) &&
    typeof value.finalFen === 'string'
  );
}

function isValidStats(value: unknown): value is ChessStats {
  if (!isRecord(value)) return false;
  const byReason = value.byReason;
  if (
    !isFiniteNumber(value.total) ||
    !isFiniteNumber(value.wins) ||
    !isFiniteNumber(value.losses) ||
    !isFiniteNumber(value.draws) ||
    !isFiniteNumber(value.currentWinStreak) ||
    !isFiniteNumber(value.bestWinStreak) ||
    !isRecord(byReason)
  ) {
    return false;
  }
  return GAME_END_REASONS.every((reason) => isFiniteNumber(byReason[reason]));
}

function createEmptyStats(): ChessStats {
  return {
    total: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    currentWinStreak: 0,
    bestWinStreak: 0,
    byReason: {
      checkmate: 0,
      stalemate: 0,
      insufficient_material: 0,
      threefold_repetition: 0,
      fifty_move_rule: 0,
      resignation: 0,
      draw_agreement: 0,
    },
  };
}

export function loadActiveGame(): ActiveGameSnapshot | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(ACTIVE_GAME_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidActiveGameSnapshot(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveActiveGame(snapshot: ActiveGameSnapshot): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(ACTIVE_GAME_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota or access errors
  }
}

export function clearActiveGame(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(ACTIVE_GAME_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function loadHistory(): GameRecord[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidGameRecord);
  } catch {
    return [];
  }
}

export function computeStats(history: GameRecord[]): ChessStats {
  const stats = createEmptyStats();
  stats.total = history.length;

  let runningStreak = 0;

  // history is newest-first; walk chronologically (oldest -> newest) for streaks
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const record = history[i];
    stats.byReason[record.reason] += 1;

    if (record.outcome === 'win') {
      stats.wins += 1;
      runningStreak += 1;
      if (runningStreak > stats.bestWinStreak) {
        stats.bestWinStreak = runningStreak;
      }
    } else if (record.outcome === 'loss') {
      stats.losses += 1;
      runningStreak = 0;
    } else {
      stats.draws += 1;
      runningStreak = 0;
    }
  }

  stats.currentWinStreak = runningStreak;
  return stats;
}

export function loadStats(): ChessStats {
  const storage = getStorage();
  if (!storage) return createEmptyStats();
  try {
    const raw = storage.getItem(STATS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidStats(parsed)) {
        return parsed;
      }
    }
  } catch {
    // Fall through to history recomputation
  }
  return computeStats(loadHistory());
}

export function recordFinishedGame(record: GameRecord): { stats: ChessStats; history: GameRecord[] } {
  const existing = loadHistory();
  const history = [record, ...existing];
  const stats = computeStats(history);

  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {
      // Ignore storage quota or access errors
    }
    try {
      storage.setItem(STATS_KEY, JSON.stringify(stats));
    } catch {
      // Ignore storage quota or access errors
    }
  }

  clearActiveGame();
  return { stats, history };
}

export function clearAllHistory(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore storage access errors
  }
  try {
    storage.removeItem(STATS_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function loadAssistsEnabled(): boolean {
  const storage = getStorage();
  if (!storage) return true;
  try {
    const raw = storage.getItem(ASSISTS_KEY);
    if (raw === null) return true;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'boolean') return parsed;
    return true;
  } catch {
    return true;
  }
}

export function saveAssistsEnabled(enabled: boolean): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(ASSISTS_KEY, JSON.stringify(enabled));
  } catch {
    // Ignore storage quota or access errors
  }
}
