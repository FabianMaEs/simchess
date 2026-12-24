export type Side = 'w' | 'b';
export type ColorChoice = 'white' | 'black' | 'random';
export type Difficulty = 'beginner' | 'club' | 'strong';
export type ThemePreference = 'system' | 'light' | 'dark';
export type MoveQuality = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
export type GameOutcome = 'win' | 'loss' | 'draw';
export type HistoryViewMode = 'board' | 'board-move' | 'moves';
export type MoveNotationMode = 'san' | 'human';

export type GameEndReason =
  | 'checkmate'
  | 'stalemate'
  | 'insufficient_material'
  | 'threefold_repetition'
  | 'fifty_move_rule'
  | 'resignation'
  | 'draw_agreement';

export interface EngineScore {
  /** Centipawns desde la perspectiva de Blancas, o null si hay mate */
  cp: number | null;
  /** Mate en N desde perspectiva de Blancas (+N ganan blancas, -N ganan negras), o null */
  mate: number | null;
}

export interface MoveAnalysis {
  scoreBefore: EngineScore;
  scoreAfter: EngineScore;
  bestMoveUci: string | null;
  cpLoss: number;
  quality: MoveQuality;
}

export interface RecordedMove {
  ply: number;
  side: Side;
  san: string;
  uci: string; // ej. 'e2e4', 'e7e8q'
  fenAfter: string;
  timestamp: number;
  analysis?: MoveAnalysis;
}

export interface ActiveGameSnapshot {
  id: string;
  startedAt: number;
  updatedAt: number;
  playerColor: Side;
  colorChoice: ColorChoice;
  difficulty: Difficulty;
  fen: string;
  moves: RecordedMove[];
  lastScore: EngineScore;
  hintsUsed: number;
}

export interface GameRecord {
  id: string;
  startedAt: number;
  finishedAt: number;
  playerColor: Side;
  difficulty: Difficulty;
  outcome: GameOutcome;
  reason: GameEndReason;
  moveCount: number; // total de medias jugadas (plies)
  moves: RecordedMove[];
  finalFen: string;
}

export interface ChessStats {
  total: number;
  wins: number;
  losses: number;
  draws: number;
  currentWinStreak: number;
  bestWinStreak: number;
  byReason: Record<GameEndReason, number>;
}

export interface DifficultyConfig {
  id: Difficulty;
  label: string;
  skillLevel: number; // 0-20
  depth: number;
  moveTimeMs: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyConfig> = {
  beginner: { id: 'beginner', label: 'Principiante', skillLevel: 1, depth: 6, moveTimeMs: 250 },
  club: { id: 'club', label: 'Club', skillLevel: 8, depth: 10, moveTimeMs: 450 },
  strong: { id: 'strong', label: 'Fuerte', skillLevel: 16, depth: 13, moveTimeMs: 700 },
};

export const REASON_LABELS: Record<GameEndReason, string> = {
  checkmate: 'Jaque mate',
  stalemate: 'Ahogado',
  insufficient_material: 'Material insuficiente',
  threefold_repetition: 'Triple repetición',
  fifty_move_rule: 'Regla de 50 movimientos',
  resignation: 'Abandono',
  draw_agreement: 'Tablas acordadas',
};

export const QUALITY_LABELS: Record<MoveQuality, string> = {
  best: 'Mejor jugada',
  good: 'Buena',
  inaccuracy: 'Imprecisión',
  mistake: 'Error',
  blunder: 'Error grave',
};
