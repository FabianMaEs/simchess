import { Chess, type Square } from 'chess.js';
import type {
  ActiveGameSnapshot,
  ColorChoice,
  Difficulty,
  EngineScore,
  GameEndReason,
  GameOutcome,
  GameRecord,
  MoveAnalysis,
  RecordedMove,
  Side,
} from '../contracts';

const SQUARE_RE = /^[a-h][1-8]$/;
const UCI_RE = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/i;

type PromotionPiece = 'q' | 'r' | 'b' | 'n';

function generateId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function cloneScore(score: EngineScore): EngineScore {
  return {
    cp: score.cp,
    mate: score.mate,
  };
}

function cloneAnalysis(analysis: MoveAnalysis): MoveAnalysis {
  return {
    scoreBefore: cloneScore(analysis.scoreBefore),
    scoreAfter: cloneScore(analysis.scoreAfter),
    bestMoveUci: analysis.bestMoveUci,
    cpLoss: analysis.cpLoss,
    quality: analysis.quality,
  };
}

function cloneMove(move: RecordedMove): RecordedMove {
  const copy: RecordedMove = {
    ply: move.ply,
    side: move.side,
    san: move.san,
    uci: move.uci,
    fenAfter: move.fenAfter,
    timestamp: move.timestamp,
  };
  if (move.analysis !== undefined) {
    copy.analysis = cloneAnalysis(move.analysis);
  }
  return copy;
}

function resolveColorChoice(colorChoice: ColorChoice): Side {
  if (colorChoice === 'white') return 'w';
  if (colorChoice === 'black') return 'b';
  return Math.random() < 0.5 ? 'w' : 'b';
}

function parseUci(uci: string): { from: string; to: string; promotion?: PromotionPiece } | null {
  const match = UCI_RE.exec(uci.trim());
  if (!match) return null;
  const from = match[1].toLowerCase();
  const to = match[2].toLowerCase();
  const promotion = match[3] ? (match[3].toLowerCase() as PromotionPiece) : undefined;
  return promotion ? { from, to, promotion } : { from, to };
}

export class ChessGame {
  private chess: Chess = new Chess();
  private id = '';
  private startedAt = 0;
  private updatedAt = 0;
  private playerColor: Side = 'w';
  private colorChoice: ColorChoice = 'white';
  private difficulty: Difficulty = 'club';
  private moves: RecordedMove[] = [];
  private lastScore: EngineScore = { cp: 0, mate: null };
  private hintsUsed = 0;

  startNew(colorChoice: ColorChoice, difficulty: Difficulty): ActiveGameSnapshot {
    const now = Date.now();
    this.chess = new Chess();
    this.id = generateId();
    this.startedAt = now;
    this.updatedAt = now;
    this.playerColor = resolveColorChoice(colorChoice);
    this.colorChoice = colorChoice;
    this.difficulty = difficulty;
    this.moves = [];
    this.lastScore = { cp: 0, mate: null };
    this.hintsUsed = 0;
    return this.toSnapshot();
  }

  restore(snapshot: ActiveGameSnapshot): void {
    this.id = snapshot.id;
    this.startedAt = snapshot.startedAt;
    this.updatedAt = snapshot.updatedAt;
    this.playerColor = snapshot.playerColor;
    this.colorChoice = snapshot.colorChoice;
    this.difficulty = snapshot.difficulty;
    this.moves = snapshot.moves.map(cloneMove);
    this.lastScore = cloneScore(snapshot.lastScore);
    this.hintsUsed = snapshot.hintsUsed;

    const replayed = new Chess();
    let replayOk = true;

    for (const move of this.moves) {
      let applied = false;
      const parsed = parseUci(move.uci);
      if (parsed) {
        try {
          const result = replayed.move(parsed);
          if (result) {
            applied = true;
          }
        } catch {
          applied = false;
        }
      }
      if (!applied && move.san) {
        try {
          const result = replayed.move(move.san);
          if (result) {
            applied = true;
          }
        } catch {
          applied = false;
        }
      }
      if (!applied) {
        replayOk = false;
        break;
      }
    }

    if (replayOk && replayed.fen() === snapshot.fen) {
      this.chess = replayed;
    } else if (replayOk && !snapshot.fen) {
      this.chess = replayed;
    } else {
      try {
        this.chess = new Chess(snapshot.fen);
      } catch {
        this.chess = replayed;
      }
    }
  }

  getDests(): Map<string, string[]> {
    const dests = new Map<string, string[]>();
    const legalMoves = this.chess.moves({ verbose: true });
    for (const move of legalMoves) {
      const existing = dests.get(move.from);
      if (existing) {
        if (!existing.includes(move.to)) {
          existing.push(move.to);
        }
      } else {
        dests.set(move.from, [move.to]);
      }
    }
    return dests;
  }

  needsPromotion(from: string, to: string): boolean {
    if (!SQUARE_RE.test(from) || !SQUARE_RE.test(to)) {
      return false;
    }
    try {
      const legalMoves = this.chess.moves({ square: from as Square, verbose: true });
      return legalMoves.some((move) => move.to === to && Boolean(move.promotion));
    } catch {
      return false;
    }
  }

  tryMove(from: string, to: string, promotion?: PromotionPiece): RecordedMove | null {
    if (!SQUARE_RE.test(from) || !SQUARE_RE.test(to)) {
      return null;
    }
    try {
      const moveInput = promotion ? { from, to, promotion } : { from, to };
      const result = this.chess.move(moveInput);
      if (!result) return null;

      const timestamp = Date.now();
      const recorded: RecordedMove = {
        ply: this.moves.length + 1,
        side: result.color as Side,
        san: result.san,
        uci: `${result.from}${result.to}${result.promotion ?? ''}`,
        fenAfter: this.chess.fen(),
        timestamp,
      };
      this.moves.push(recorded);
      this.updatedAt = timestamp;
      return cloneMove(recorded);
    } catch {
      return null;
    }
  }

  applyUciMove(uci: string): RecordedMove | null {
    const parsed = parseUci(uci);
    if (!parsed) return null;
    return this.tryMove(parsed.from, parsed.to, parsed.promotion);
  }

  attachAnalysis(ply: number, analysis: MoveAnalysis): void {
    const move = this.moves.find((item) => item.ply === ply);
    if (!move) return;
    move.analysis = cloneAnalysis(analysis);
    this.updatedAt = Date.now();
  }

  setLastScore(score: EngineScore): void {
    this.lastScore = cloneScore(score);
    this.updatedAt = Date.now();
  }

  incrementHints(): void {
    this.hintsUsed += 1;
    this.updatedAt = Date.now();
  }

  undoLastTurn(): boolean {
    if (this.moves.length === 0) {
      return false;
    }

    const currentTurn = this.getTurn();
    const isPlayersTurn = currentTurn === this.playerColor;

    // Never undo White's move 1 when player is Black
    if (this.playerColor === 'b' && this.moves.length === 1) {
      return false;
    }

    const pliesToUndo = isPlayersTurn ? 2 : 1;
    if (this.moves.length < pliesToUndo) {
      return false;
    }
    if (this.chess.history().length < pliesToUndo) {
      return false;
    }

    for (let i = 0; i < pliesToUndo; i += 1) {
      const undone = this.chess.undo();
      if (!undone) {
        return false;
      }
      this.moves.pop();
    }

    this.updatedAt = Date.now();
    return true;
  }

  getGameOver(): { outcome: GameOutcome; reason: GameEndReason } | null {
    if (this.chess.isCheckmate()) {
      const matedSide = this.getTurn();
      return {
        outcome: matedSide === this.playerColor ? 'loss' : 'win',
        reason: 'checkmate',
      };
    }
    if (this.chess.isStalemate()) {
      return { outcome: 'draw', reason: 'stalemate' };
    }
    if (this.chess.isInsufficientMaterial()) {
      return { outcome: 'draw', reason: 'insufficient_material' };
    }
    if (this.chess.isThreefoldRepetition()) {
      return { outcome: 'draw', reason: 'threefold_repetition' };
    }
    if (this.chess.isDrawByFiftyMoves()) {
      return { outcome: 'draw', reason: 'fifty_move_rule' };
    }
    if (this.chess.isDraw()) {
      return { outcome: 'draw', reason: 'fifty_move_rule' };
    }
    return null;
  }

  toSnapshot(): ActiveGameSnapshot {
    return {
      id: this.id,
      startedAt: this.startedAt,
      updatedAt: this.updatedAt,
      playerColor: this.playerColor,
      colorChoice: this.colorChoice,
      difficulty: this.difficulty,
      fen: this.chess.fen(),
      moves: this.moves.map(cloneMove),
      lastScore: cloneScore(this.lastScore),
      hintsUsed: this.hintsUsed,
    };
  }

  getSnapshot(): ActiveGameSnapshot {
    return this.toSnapshot();
  }

  toRecord(outcome: GameOutcome, reason: GameEndReason): GameRecord {
    return {
      id: this.id,
      startedAt: this.startedAt,
      finishedAt: Date.now(),
      playerColor: this.playerColor,
      difficulty: this.difficulty,
      outcome,
      reason,
      moveCount: this.moves.length,
      moves: this.moves.map(cloneMove),
      finalFen: this.chess.fen(),
    };
  }

  getTurn(): Side {
    return this.chess.turn() as Side;
  }

  isCheck(): boolean {
    return this.chess.inCheck();
  }

  getLastMoveSquares(): [string, string] | undefined {
    if (this.moves.length === 0) return undefined;
    const lastMove = this.moves[this.moves.length - 1];
    if (lastMove.uci.length < 4) return undefined;
    return [lastMove.uci.slice(0, 2), lastMove.uci.slice(2, 4)];
  }

  getFen(): string {
    return this.chess.fen();
  }

  getCheckKingSquare(): string | undefined {
    if (!this.chess.inCheck()) return undefined;
    const turn = this.getTurn();
    const board = this.chess.board();
    for (const row of board) {
      for (const piece of row) {
        if (piece && piece.type === 'k' && piece.color === turn) {
          return piece.square;
        }
      }
    }
    return undefined;
  }
}
