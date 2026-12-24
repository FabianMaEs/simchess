import { describe, expect, it } from 'vitest';
import {
  classifyMove,
  formatScore,
  parseUciInfoLine,
  scoreToWinProbability,
} from './eval';
import { cmdGo, cmdSetSkillLevel, parseBestMoveLine } from './uci';

describe('parseUciInfoLine', () => {
  it('parses centipawn score from White perspective without flipping', () => {
    const line = 'info depth 12 seldepth 18 multipv 1 score cp 145 nodes 12345 pv e2e4 e7e5 g1f3';
    expect(parseUciInfoLine(line, 'w')).toEqual({
      depth: 12,
      score: { cp: 145, mate: null },
      pvFirstMove: 'e2e4',
    });
  });

  it('negates centipawn score when sideToMove is Black', () => {
    const line = 'info depth 10 score cp 85 pv e7e5 g1f3';
    expect(parseUciInfoLine(line, 'b')).toEqual({
      depth: 10,
      score: { cp: -85, mate: null },
      pvFirstMove: 'e7e5',
    });
  });

  it('converts negative Black cp score to positive White cp score without -0', () => {
    const zeroLine = 'info depth 8 score cp 0 pv d2d4';
    const parsedZero = parseUciInfoLine(zeroLine, 'b');
    expect(parsedZero).toEqual({
      depth: 8,
      score: { cp: 0, mate: null },
      pvFirstMove: 'd2d4',
    });
    expect(Object.is(parsedZero?.score.cp, -0)).toBe(false);

    const negLine = 'info depth 11 score cp -210 pv c7c5';
    expect(parseUciInfoLine(negLine, 'b')).toEqual({
      depth: 11,
      score: { cp: 210, mate: null },
      pvFirstMove: 'c7c5',
    });
  });

  it('normalizes positive and negative mate scores to White perspective', () => {
    expect(parseUciInfoLine('info depth 14 score mate 3 pv d1h5 g7g6', 'w')).toEqual({
      depth: 14,
      score: { cp: null, mate: 3 },
      pvFirstMove: 'd1h5',
    });

    expect(parseUciInfoLine('info depth 14 score mate -2 pv f7f6 d1h5', 'w')).toEqual({
      depth: 14,
      score: { cp: null, mate: -2 },
      pvFirstMove: 'f7f6',
    });

    expect(parseUciInfoLine('info depth 14 score mate 2 pv h4h5 g2g3', 'b')).toEqual({
      depth: 14,
      score: { cp: null, mate: -2 },
      pvFirstMove: 'h4h5',
    });

    expect(parseUciInfoLine('info depth 14 score mate -4 pv a7a6 d1f3', 'b')).toEqual({
      depth: 14,
      score: { cp: null, mate: 4 },
      pvFirstMove: 'a7a6',
    });
  });

  it('ignores lowerbound and upperbound info lines', () => {
    expect(parseUciInfoLine('info depth 10 score cp 120 lowerbound pv e2e4', 'w')).toBeNull();
    expect(parseUciInfoLine('info depth 10 score cp -80 upperbound pv e7e5', 'b')).toBeNull();
    expect(parseUciInfoLine('info depth 12 score mate 3 lowerbound pv d1h5', 'w')).toBeNull();
  });

  it('ignores secondary multipv lines and non-score info lines', () => {
    expect(parseUciInfoLine('info depth 10 multipv 2 score cp 40 pv d2d4', 'w')).toBeNull();
    expect(parseUciInfoLine('info string NNUE evaluation enabled', 'w')).toBeNull();
    expect(parseUciInfoLine('info depth 10 nodes 500 nps 1000', 'w')).toBeNull();
    expect(parseUciInfoLine('bestmove e2e4 ponder e7e5', 'w')).toBeNull();
  });

  it('handles promotions in pv first move and missing pv', () => {
    expect(parseUciInfoLine('info depth 9 score cp 900 pv e7e8q', 'w')).toEqual({
      depth: 9,
      score: { cp: 900, mate: null },
      pvFirstMove: 'e7e8q',
    });

    expect(parseUciInfoLine('info depth 9 score cp 15', 'w')).toEqual({
      depth: 9,
      score: { cp: 15, mate: null },
      pvFirstMove: null,
    });
  });
});

describe('scoreToWinProbability', () => {
  it('returns 50 at equal position', () => {
    expect(scoreToWinProbability({ cp: 0, mate: null })).toBeCloseTo(50, 6);
  });

  it('matches Lichess logistic curve for positive and negative cp symmetrically', () => {
    const pos = scoreToWinProbability({ cp: 300, mate: null });
    const neg = scoreToWinProbability({ cp: -300, mate: null });
    const expectedPos = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * 300)) - 1);

    expect(pos).toBeCloseTo(expectedPos, 6);
    expect(neg).toBeCloseTo(100 - expectedPos, 6);
    expect(pos).toBeGreaterThan(70);
    expect(neg).toBeLessThan(30);
  });

  it('returns 100 for White mate and 0 for Black mate', () => {
    expect(scoreToWinProbability({ cp: null, mate: 1 })).toBe(100);
    expect(scoreToWinProbability({ cp: null, mate: 12 })).toBe(100);
    expect(scoreToWinProbability({ cp: null, mate: -1 })).toBe(0);
    expect(scoreToWinProbability({ cp: null, mate: -5 })).toBe(0);
  });
});

describe('formatScore', () => {
  it('formats centipawns and mates cleanly', () => {
    expect(formatScore({ cp: 140, mate: null })).toBe('+1.4');
    expect(formatScore({ cp: -80, mate: null })).toBe('-0.8');
    expect(formatScore({ cp: 0, mate: null })).toBe('0.0');
    expect(formatScore({ cp: -4, mate: null })).toBe('0.0');
    expect(formatScore({ cp: 4, mate: null })).toBe('0.0');
    expect(formatScore({ cp: null, mate: 3 })).toBe('M3');
    expect(formatScore({ cp: null, mate: -2 })).toBe('-M2');
    expect(formatScore({ cp: null, mate: 0 })).toBe('M0');
  });
});

describe('classifyMove', () => {
  it('classifies all five quality bands for White', () => {
    expect(
      classifyMove({ cp: 50, mate: null }, { cp: 40, mate: null }, 'w', 'd2d4', 'e2e4'),
    ).toMatchObject({ cpLoss: 10, quality: 'best' });

    expect(
      classifyMove({ cp: 50, mate: null }, { cp: 10, mate: null }, 'w', 'c2c4', 'e2e4'),
    ).toMatchObject({ cpLoss: 40, quality: 'good' });

    expect(
      classifyMove({ cp: 50, mate: null }, { cp: -40, mate: null }, 'w', 'a2a3', 'e2e4'),
    ).toMatchObject({ cpLoss: 90, quality: 'inaccuracy' });

    expect(
      classifyMove({ cp: 50, mate: null }, { cp: -130, mate: null }, 'w', 'f2f3', 'e2e4'),
    ).toMatchObject({ cpLoss: 180, quality: 'mistake' });

    expect(
      classifyMove({ cp: 50, mate: null }, { cp: -260, mate: null }, 'w', 'g2g4', 'e2e4'),
    ).toMatchObject({ cpLoss: 310, quality: 'blunder' });
  });

  it('checks exact threshold boundaries', () => {
    const before = { cp: 100, mate: null };
    expect(classifyMove(before, { cp: 85, mate: null }, 'w', 'a2a3', 'e2e4').quality).toBe('best');
    expect(classifyMove(before, { cp: 50, mate: null }, 'w', 'a2a3', 'e2e4').quality).toBe('good');
    expect(classifyMove(before, { cp: -10, mate: null }, 'w', 'a2a3', 'e2e4').quality).toBe('inaccuracy');
    expect(classifyMove(before, { cp: -130, mate: null }, 'w', 'a2a3', 'e2e4').quality).toBe('mistake');
    expect(classifyMove(before, { cp: -131, mate: null }, 'w', 'a2a3', 'e2e4').quality).toBe('blunder');
  });

  it('classifies Black moves from Black perspective and clamps cpLoss >= 0', () => {
    // Score improved for Black (White went from +20 to -30) -> cpLoss clamped to 0
    expect(
      classifyMove({ cp: 20, mate: null }, { cp: -30, mate: null }, 'b', 'c7c5', 'e7e5'),
    ).toMatchObject({ cpLoss: 0, quality: 'best' });

    // Score worsened for Black (White went from -100 to +160) -> cpLoss 260 blunder
    expect(
      classifyMove({ cp: -100, mate: null }, { cp: 160, mate: null }, 'b', 'f7f6', 'e7e5'),
    ).toMatchObject({ cpLoss: 260, quality: 'blunder' });
  });

  it('marks exact bestMoveUci match as best regardless of depth noise', () => {
    const result = classifyMove(
      { cp: 120, mate: null },
      { cp: 40, mate: null },
      'w',
      'E2E4',
      'e2e4',
    );
    expect(result.quality).toBe('best');
    expect(result.bestMoveUci).toBe('e2e4');
  });

  it('catches missed forced mates and blundered mates', () => {
    // White had mate in 3, played a move giving only +1.5
    const missedMate = classifyMove(
      { cp: null, mate: 3 },
      { cp: 150, mate: null },
      'w',
      'd1f3',
      'd1h5',
    );
    expect(missedMate.quality).toBe('blunder');
    expect(missedMate.cpLoss).toBe(9850);

    // Black was equal, blundered into getting mated by White in 2
    const blunderedMate = classifyMove(
      { cp: 0, mate: null },
      { cp: null, mate: 2 },
      'b',
      'g7g5',
      'e7e5',
    );
    expect(blunderedMate.quality).toBe('blunder');
    expect(blunderedMate.cpLoss).toBe(10000);
  });
});

describe('uci helpers', () => {
  it('parses bestmove lines including ponder and (none)', () => {
    expect(parseBestMoveLine('bestmove e2e4 ponder e7e5')).toEqual({
      bestMove: 'e2e4',
      ponder: 'e7e5',
    });
    expect(parseBestMoveLine('bestmove (none)')).toEqual({
      bestMove: null,
      ponder: null,
    });
    expect(parseBestMoveLine('bestmove 0000')).toEqual({
      bestMove: null,
      ponder: null,
    });
    expect(parseBestMoveLine('info depth 1 score cp 10')).toBeNull();
  });

  it('builds clamped skill level and go commands', () => {
    expect(cmdSetSkillLevel(-5)).toBe('setoption name Skill Level value 0');
    expect(cmdSetSkillLevel(25)).toBe('setoption name Skill Level value 20');
    expect(cmdSetSkillLevel(8)).toBe('setoption name Skill Level value 8');
    expect(cmdGo({ depth: 10, moveTimeMs: 450 })).toBe('go depth 10 movetime 450');
    expect(cmdGo({ depth: 12 })).toBe('go depth 12');
  });
});
