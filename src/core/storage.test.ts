import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACTIVE_GAME_KEY,
  ASSISTS_KEY,
  HISTORY_KEY,
  STATS_KEY,
  clearActiveGame,
  clearAllHistory,
  computeStats,
  loadActiveGame,
  loadAssistsEnabled,
  loadHistory,
  loadStats,
  recordFinishedGame,
  saveActiveGame,
  saveAssistsEnabled,
} from './storage';
import type { ActiveGameSnapshot, GameEndReason, GameOutcome, GameRecord } from '../contracts';

function makeSnapshot(overrides: Partial<ActiveGameSnapshot> = {}): ActiveGameSnapshot {
  return {
    id: 'active-1',
    startedAt: 1000,
    updatedAt: 2000,
    playerColor: 'w',
    colorChoice: 'white',
    difficulty: 'club',
    fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    moves: [
      {
        ply: 1,
        side: 'w',
        san: 'e4',
        uci: 'e2e4',
        fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        timestamp: 2000,
      },
    ],
    lastScore: { cp: 30, mate: null },
    hintsUsed: 0,
    ...overrides,
  };
}

function makeRecord(id: string, outcome: GameOutcome, reason: GameEndReason, finishedAt: number): GameRecord {
  return {
    id,
    startedAt: finishedAt - 1000,
    finishedAt,
    playerColor: 'w',
    difficulty: 'club',
    outcome,
    reason,
    moveCount: 10,
    moves: [],
    finalFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  };
}

describe('storage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saves, loads, and clears active game', () => {
    expect(loadActiveGame()).toBeNull();

    const snap = makeSnapshot();
    saveActiveGame(snap);
    expect(localStorage.getItem(ACTIVE_GAME_KEY)).not.toBeNull();
    expect(loadActiveGame()).toEqual(snap);

    clearActiveGame();
    expect(loadActiveGame()).toBeNull();
  });

  it('computes win streaks chronologically from newest-first history and counts byReason', () => {
    // Newest-first order: [win, win, draw, win, win, win, loss, win]
    // Chronological order: [win, loss, win, win, win, draw, win, win]
    // Expected: bestWinStreak = 3, currentWinStreak = 2
    const history: GameRecord[] = [
      makeRecord('8', 'win', 'checkmate', 8000),
      makeRecord('7', 'win', 'resignation', 7000),
      makeRecord('6', 'draw', 'stalemate', 6000),
      makeRecord('5', 'win', 'checkmate', 5000),
      makeRecord('4', 'win', 'checkmate', 4000),
      makeRecord('3', 'win', 'resignation', 3000),
      makeRecord('2', 'loss', 'resignation', 2000),
      makeRecord('1', 'win', 'checkmate', 1000),
    ];

    const stats = computeStats(history);
    expect(stats.total).toBe(8);
    expect(stats.wins).toBe(6);
    expect(stats.losses).toBe(1);
    expect(stats.draws).toBe(1);
    expect(stats.currentWinStreak).toBe(2);
    expect(stats.bestWinStreak).toBe(3);
    expect(stats.byReason).toEqual({
      checkmate: 4,
      stalemate: 1,
      insufficient_material: 0,
      threefold_repetition: 0,
      fifty_move_rule: 0,
      resignation: 3,
      draw_agreement: 0,
    });
  });

  it('prepends finished games, recomputes stats, and clears active game', () => {
    saveActiveGame(makeSnapshot());

    const r1 = makeRecord('g1', 'win', 'checkmate', 1000);
    const res1 = recordFinishedGame(r1);
    expect(loadActiveGame()).toBeNull();
    expect(res1.history.map((g) => g.id)).toEqual(['g1']);
    expect(res1.stats.currentWinStreak).toBe(1);
    expect(res1.stats.bestWinStreak).toBe(1);

    const r2 = makeRecord('g2', 'loss', 'resignation', 2000);
    const res2 = recordFinishedGame(r2);
    expect(res2.history.map((g) => g.id)).toEqual(['g2', 'g1']);
    expect(res2.stats.total).toBe(2);
    expect(res2.stats.wins).toBe(1);
    expect(res2.stats.losses).toBe(1);
    expect(res2.stats.currentWinStreak).toBe(0);
    expect(res2.stats.bestWinStreak).toBe(1);
    expect(res2.stats.byReason.resignation).toBe(1);
    expect(loadHistory()).toEqual(res2.history);
    expect(loadStats()).toEqual(res2.stats);

    clearAllHistory();
    expect(loadHistory()).toEqual([]);
    expect(loadStats().total).toBe(0);
  });

  it('recovers gracefully from corrupted localStorage entries', () => {
    localStorage.setItem(ACTIVE_GAME_KEY, '{not-json');
    expect(loadActiveGame()).toBeNull();

    localStorage.setItem(ACTIVE_GAME_KEY, JSON.stringify({ id: 'broken' }));
    expect(loadActiveGame()).toBeNull();

    localStorage.setItem(HISTORY_KEY, 'not-an-array');
    expect(loadHistory()).toEqual([]);

    const valid = makeRecord('ok', 'win', 'checkmate', 1000);
    localStorage.setItem(HISTORY_KEY, JSON.stringify([valid, { bogus: true }]));
    expect(loadHistory()).toEqual([valid]);

    localStorage.setItem(STATS_KEY, '{"total": "bad"}');
    // Falls back to recomputing from valid history
    const fallbackStats = loadStats();
    expect(fallbackStats.total).toBe(1);
    expect(fallbackStats.wins).toBe(1);
  });

  it('never throws when localStorage throws', () => {
    const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Quota or security error');
    });
    const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Quota exceeded');
    });
    const removeSpy = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('Security error');
    });

    expect(() => saveActiveGame(makeSnapshot())).not.toThrow();
    expect(loadActiveGame()).toBeNull();
    expect(loadHistory()).toEqual([]);
    expect(loadStats().total).toBe(0);
    expect(() => recordFinishedGame(makeRecord('x', 'draw', 'draw_agreement', 1000))).not.toThrow();
    expect(() => clearActiveGame()).not.toThrow();
    expect(() => clearAllHistory()).not.toThrow();
    expect(loadAssistsEnabled()).toBe(true);
    expect(() => saveAssistsEnabled(false)).not.toThrow();

    getSpy.mockRestore();
    setSpy.mockRestore();
    removeSpy.mockRestore();
  });

  it('persists assists toggle with default true and safe recovery', () => {
    expect(loadAssistsEnabled()).toBe(true);

    saveAssistsEnabled(false);
    expect(localStorage.getItem(ASSISTS_KEY)).toBe('false');
    expect(loadAssistsEnabled()).toBe(false);

    saveAssistsEnabled(true);
    expect(localStorage.getItem(ASSISTS_KEY)).toBe('true');
    expect(loadAssistsEnabled()).toBe(true);

    localStorage.setItem(ASSISTS_KEY, '{corrupt');
    expect(loadAssistsEnabled()).toBe(true);

    localStorage.setItem(ASSISTS_KEY, '"not-a-boolean"');
    expect(loadAssistsEnabled()).toBe(true);
  });
});
