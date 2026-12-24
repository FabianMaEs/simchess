import { describe, expect, it } from 'vitest';
import { ChessGame } from './game';
import type { ActiveGameSnapshot, MoveAnalysis } from '../contracts';

describe('ChessGame', () => {
  it('starts a new game and resolves color choice', () => {
    const game = new ChessGame();
    const whiteSnap = game.startNew('white', 'club');
    expect(whiteSnap.playerColor).toBe('w');
    expect(whiteSnap.colorChoice).toBe('white');
    expect(whiteSnap.difficulty).toBe('club');
    expect(whiteSnap.moves).toHaveLength(0);
    expect(whiteSnap.hintsUsed).toBe(0);
    expect(whiteSnap.lastScore).toEqual({ cp: 0, mate: null });
    expect(game.getTurn()).toBe('w');

    const blackSnap = game.startNew('black', 'strong');
    expect(blackSnap.playerColor).toBe('b');
    expect(blackSnap.difficulty).toBe('strong');

    const randomSnap = game.startNew('random', 'beginner');
    expect(['w', 'b']).toContain(randomSnap.playerColor);
  });

  it('computes legal dests without duplicates and rejects illegal moves', () => {
    const game = new ChessGame();
    game.startNew('white', 'club');

    const dests = game.getDests();
    expect(dests.get('e2')).toEqual(expect.arrayContaining(['e3', 'e4']));
    expect(dests.get('e7')).toBeUndefined();

    expect(game.tryMove('e2', 'e5')).toBeNull();
    expect(game.tryMove('e7', 'e5')).toBeNull();
    expect(game.tryMove('z9', 'e4')).toBeNull();
    expect(game.applyUciMove('invalid')).toBeNull();

    const move = game.tryMove('e2', 'e4');
    expect(move).not.toBeNull();
    expect(move?.ply).toBe(1);
    expect(move?.side).toBe('w');
    expect(move?.san).toBe('e4');
    expect(move?.uci).toBe('e2e4');
    expect(game.getLastMoveSquares()).toEqual(['e2', 'e4']);
    expect(game.getTurn()).toBe('b');
  });

  it('detects and executes pawn promotion properly', () => {
    const game = new ChessGame();
    const promotionFen = '7k/P7/8/8/8/8/8/7K w - - 0 1';
    const snap: ActiveGameSnapshot = {
      id: 'promo-test',
      startedAt: 1,
      updatedAt: 1,
      playerColor: 'w',
      colorChoice: 'white',
      difficulty: 'club',
      fen: promotionFen,
      moves: [],
      lastScore: { cp: 0, mate: null },
      hintsUsed: 0,
    };
    game.restore(snap);

    expect(game.needsPromotion('a7', 'a8')).toBe(true);
    expect(game.needsPromotion('h1', 'g1')).toBe(false);
    expect(game.needsPromotion('zz', 'a8')).toBe(false);

    // Without promotion piece, illegal
    expect(game.tryMove('a7', 'a8')).toBeNull();

    // Legal destinations must not duplicate a8 for all 4 promotions
    expect(game.getDests().get('a7')).toEqual(['a8']);

    const promoted = game.applyUciMove('a7a8q');
    expect(promoted).not.toBeNull();
    expect(promoted?.uci).toBe('a7a8q');
    expect(promoted?.san).toBe('a8=Q+');
    expect(game.isCheck()).toBe(true);
    expect(game.getCheckKingSquare()).toBe('h8');
  });

  it("detects Scholar's mate as win for White and loss for Black", () => {
    const game = new ChessGame();
    game.startNew('white', 'club');
    expect(game.tryMove('e2', 'e4')).not.toBeNull();
    expect(game.tryMove('e7', 'e5')).not.toBeNull();
    expect(game.tryMove('d1', 'h5')).not.toBeNull();
    expect(game.tryMove('b8', 'c6')).not.toBeNull();
    expect(game.tryMove('f1', 'c4')).not.toBeNull();
    expect(game.tryMove('g8', 'f6')).not.toBeNull();
    expect(game.tryMove('h5', 'f7')).not.toBeNull();

    expect(game.isCheck()).toBe(true);
    expect(game.getCheckKingSquare()).toBe('e8');
    expect(game.getGameOver()).toEqual({ outcome: 'win', reason: 'checkmate' });

    const snap = game.toSnapshot();
    const blackGame = new ChessGame();
    blackGame.restore({ ...snap, playerColor: 'b', colorChoice: 'black' });
    expect(blackGame.getGameOver()).toEqual({ outcome: 'loss', reason: 'checkmate' });
  });

  it('detects stalemate accurately', () => {
    const game = new ChessGame();
    game.restore({
      id: 'stalemate',
      startedAt: 1,
      updatedAt: 1,
      playerColor: 'w',
      colorChoice: 'white',
      difficulty: 'club',
      fen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1',
      moves: [],
      lastScore: { cp: 0, mate: null },
      hintsUsed: 0,
    });

    expect(game.isCheck()).toBe(false);
    expect(game.getGameOver()).toEqual({ outcome: 'draw', reason: 'stalemate' });
  });

  it('detects insufficient material accurately', () => {
    const game = new ChessGame();
    game.restore({
      id: 'insufficient',
      startedAt: 1,
      updatedAt: 1,
      playerColor: 'w',
      colorChoice: 'white',
      difficulty: 'club',
      fen: '7k/8/8/8/8/8/8/7K w - - 0 1',
      moves: [],
      lastScore: { cp: 0, mate: null },
      hintsUsed: 0,
    });

    expect(game.getGameOver()).toEqual({ outcome: 'draw', reason: 'insufficient_material' });
  });

  it('preserves threefold repetition history across restore()', () => {
    const game = new ChessGame();
    game.startNew('white', 'club');

    // Initial position (1)
    expect(game.tryMove('g1', 'f3')).not.toBeNull();
    expect(game.tryMove('g8', 'f6')).not.toBeNull();
    expect(game.tryMove('f3', 'g1')).not.toBeNull();
    expect(game.tryMove('f6', 'g8')).not.toBeNull(); // (2)
    expect(game.getGameOver()).toBeNull();

    // Save & restore mid-sequence to confirm history is rebuilt, not just FEN
    const saved = game.toSnapshot();
    const restored = new ChessGame();
    restored.restore(saved);

    expect(restored.tryMove('g1', 'f3')).not.toBeNull();
    expect(restored.tryMove('g8', 'f6')).not.toBeNull();
    expect(restored.tryMove('f3', 'g1')).not.toBeNull();
    expect(restored.tryMove('f6', 'g8')).not.toBeNull(); // (3)

    expect(restored.getGameOver()).toEqual({
      outcome: 'draw',
      reason: 'threefold_repetition',
    });

    // Restore AFTER threefold repetition was already reached
    const finalSaved = restored.toSnapshot();
    const restoredAfter = new ChessGame();
    restoredAfter.restore(finalSaved);
    expect(restoredAfter.getGameOver()).toEqual({
      outcome: 'draw',
      reason: 'threefold_repetition',
    });
  });

  it('handles undoLastTurn properly for White and Black', () => {
    // Player as White
    const whiteGame = new ChessGame();
    whiteGame.startNew('white', 'club');
    expect(whiteGame.undoLastTurn()).toBe(false);

    // After player move (AI's turn) -> undo 1 ply
    whiteGame.tryMove('e2', 'e4');
    expect(whiteGame.getTurn()).toBe('b');
    expect(whiteGame.undoLastTurn()).toBe(true);
    expect(whiteGame.getTurn()).toBe('w');
    expect(whiteGame.getSnapshot().moves).toHaveLength(0);

    // After player + AI move (player's turn) -> undo 2 plies
    whiteGame.tryMove('e2', 'e4');
    whiteGame.tryMove('e7', 'e5');
    expect(whiteGame.getTurn()).toBe('w');
    expect(whiteGame.undoLastTurn()).toBe(true);
    expect(whiteGame.getTurn()).toBe('w');
    expect(whiteGame.getSnapshot().moves).toHaveLength(0);

    // Player as Black
    const blackGame = new ChessGame();
    blackGame.startNew('black', 'club');
    blackGame.tryMove('e2', 'e4'); // White move 1
    expect(blackGame.getTurn()).toBe('b');
    // Never undo White's move 1 when player is Black
    expect(blackGame.undoLastTurn()).toBe(false);
    expect(blackGame.getSnapshot().moves).toHaveLength(1);

    // Player (Black) replies, AI thinking -> undo 1 ply back to Black's turn
    blackGame.tryMove('e7', 'e5');
    expect(blackGame.getTurn()).toBe('w');
    expect(blackGame.undoLastTurn()).toBe(true);
    expect(blackGame.getTurn()).toBe('b');
    expect(blackGame.getSnapshot().moves).toHaveLength(1);

    // Player replies + White plays move 2 -> undo 2 plies back to Black's turn (after White move 1)
    blackGame.tryMove('e7', 'e5');
    blackGame.tryMove('g1', 'f3');
    expect(blackGame.getTurn()).toBe('b');
    expect(blackGame.undoLastTurn()).toBe(true);
    expect(blackGame.getTurn()).toBe('b');
    expect(blackGame.getSnapshot().moves).toHaveLength(1);
    expect(blackGame.getSnapshot().moves[0].san).toBe('e4');
  });

  it('clones snapshots and attaches analysis / hints / scores safely', () => {
    const game = new ChessGame();
    game.startNew('white', 'club');
    game.tryMove('e2', 'e4');

    const analysis: MoveAnalysis = {
      scoreBefore: { cp: 20, mate: null },
      scoreAfter: { cp: 35, mate: null },
      bestMoveUci: 'e2e4',
      cpLoss: 0,
      quality: 'best',
    };
    game.attachAnalysis(1, analysis);
    game.setLastScore({ cp: 35, mate: null });
    game.incrementHints();

    // Mutate external object to ensure internal state was cloned
    analysis.cpLoss = 999;

    const snap = game.getSnapshot();
    expect(snap.moves[0].analysis?.cpLoss).toBe(0);
    expect(snap.lastScore).toEqual({ cp: 35, mate: null });
    expect(snap.hintsUsed).toBe(1);

    snap.moves.push({
      ply: 2,
      side: 'b',
      san: 'e5',
      uci: 'e7e5',
      fenAfter: snap.fen,
      timestamp: Date.now(),
    });
    expect(game.getSnapshot().moves).toHaveLength(1);

    const record = game.toRecord('win', 'resignation');
    expect(record.moveCount).toBe(1);
    expect(record.outcome).toBe('win');
    expect(record.reason).toBe('resignation');
    expect(record.finalFen).toBe(game.getFen());
  });
});
