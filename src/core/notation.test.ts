import { describe, expect, it } from 'vitest';
import {
  formatLossHuman,
  formatMoveHuman,
  formatMoveHumanShort,
  stripCheckSymbols,
} from './notation';
import type { RecordedMove, Side } from '../contracts';

function makeMove(san: string, uci: string, side: Side = 'w', ply = 1): RecordedMove {
  return {
    ply,
    side,
    san,
    uci,
    fenAfter: '8/8/8/8/8/8/8/8 w - - 0 1',
    timestamp: 1000,
  };
}

describe('notation', () => {
  it('formats all pieces with proper gender agreement in Spanish', () => {
    expect(formatMoveHuman(makeMove('e4', 'e2e4', 'w'))).toBe('Peón blanco de e2 a e4');
    expect(formatMoveHuman(makeMove('e5', 'e7e5', 'b'))).toBe('Peón negro de e7 a e5');
    expect(formatMoveHuman(makeMove('Nf3', 'g1f3', 'w'))).toBe('Caballo blanco de g1 a f3');
    expect(formatMoveHuman(makeMove('Nc6', 'b8c6', 'b'))).toBe('Caballo negro de b8 a c6');
    expect(formatMoveHuman(makeMove('Bc4', 'f1c4', 'w'))).toBe('Alfil blanco de f1 a c4');
    expect(formatMoveHuman(makeMove('Bb4', 'f8b4', 'b'))).toBe('Alfil negro de f8 a b4');
    expect(formatMoveHuman(makeMove('Rd1', 'a1d1', 'w'))).toBe('Torre blanca de a1 a d1');
    expect(formatMoveHuman(makeMove('Re8', 'f8e8', 'b'))).toBe('Torre negra de f8 a e8');
    expect(formatMoveHuman(makeMove('Qh5', 'd1h5', 'w'))).toBe('Dama blanca de d1 a h5');
    expect(formatMoveHuman(makeMove('Qd6', 'd8d6', 'b'))).toBe('Dama negra de d8 a d6');
    expect(formatMoveHuman(makeMove('Ke2', 'e1e2', 'w'))).toBe('Rey blanco de e1 a e2');
    expect(formatMoveHuman(makeMove('Kd7', 'e8d7', 'b'))).toBe('Rey negro de e8 a d7');
  });

  it('formats captures cleanly', () => {
    expect(formatMoveHuman(makeMove('dxe5', 'd4e5', 'w'))).toBe('Peón blanco de d4 captura en e5');
    expect(formatMoveHuman(makeMove('Rxd8', 'd1d8', 'w'))).toBe('Torre blanca de d1 captura en d8');
    expect(formatMoveHuman(makeMove('Qxf7#', 'h5f7', 'w'))).toBe(
      'Dama blanca de h5 captura en f7 (jaque mate)',
    );
  });

  it('formats castling short and long for both sides', () => {
    expect(formatMoveHuman(makeMove('O-O', 'e1g1', 'w'))).toBe('Blancas hacen enroque corto');
    expect(formatMoveHuman(makeMove('O-O', 'e8g8', 'b'))).toBe('Negras hacen enroque corto');
    expect(formatMoveHuman(makeMove('O-O-O', 'e1c1', 'w'))).toBe('Blancas hacen enroque largo');
    expect(formatMoveHuman(makeMove('O-O-O+', 'e8c8', 'b'))).toBe(
      'Negras hacen enroque largo (jaque)',
    );
  });

  it('formats simple and capture promotions with check and mate suffixes', () => {
    expect(formatMoveHuman(makeMove('e8=Q', 'e7e8q', 'w'))).toBe(
      'Peón blanco de e7 corona en Dama en e8',
    );
    expect(formatMoveHuman(makeMove('a8=Q+', 'a7a8q', 'w'))).toBe(
      'Peón blanco de a7 corona en Dama en a8 (jaque)',
    );
    expect(formatMoveHuman(makeMove('dxe8=R', 'd7e8r', 'w'))).toBe(
      'Peón blanco de d7 captura en e8 y corona en Torre',
    );
    expect(formatMoveHuman(makeMove('bxc1=N#', 'b2c1n', 'b'))).toBe(
      'Peón negro de b2 captura en c1 y corona en Caballo (jaque mate)',
    );
    // Promotion detected via 5th char of UCI when SAN lacks "=X"
    expect(formatMoveHuman(makeMove('e8', 'e7e8b', 'w'))).toBe(
      'Peón blanco de e7 corona en Alfil en e8',
    );
  });

  it('formats short human labels for the last-move chip', () => {
    expect(formatMoveHumanShort(makeMove('f4', 'f2f4', 'w'))).toBe('Peón a f4');
    expect(formatMoveHumanShort(makeMove('dxe5', 'd4e5', 'w'))).toBe('Peón captura en e5');
    expect(formatMoveHumanShort(makeMove('Nf6', 'g8f6', 'b'))).toBe('Caballo a f6');
    expect(formatMoveHumanShort(makeMove('O-O', 'e1g1', 'w'))).toBe('Enroque corto');
    expect(formatMoveHumanShort(makeMove('O-O-O', 'e8c8', 'b'))).toBe('Enroque largo');
    expect(formatMoveHumanShort(makeMove('e8=Q', 'e7e8q', 'w'))).toBe('Peón corona en Dama en e8');
    expect(formatMoveHumanShort(makeMove('dxe8=Q+', 'd7e8q', 'w'))).toBe(
      'Peón captura en e8 y corona en Dama (jaque)',
    );
  });

  it('strips check symbols without removing checkmate symbols', () => {
    expect(stripCheckSymbols('Bb5+')).toBe('Bb5');
    expect(stripCheckSymbols('a8=Q+')).toBe('a8=Q');
    expect(stripCheckSymbols('Qxf7#')).toBe('Qxf7#');
    expect(stripCheckSymbols('e4')).toBe('e4');
  });

  it('formats cp loss in natural Spanish', () => {
    expect(formatLossHuman(0, 'best')).toBe('Jugada óptima');
    expect(formatLossHuman(10, 'good')).toBe('Jugada óptima');
    expect(formatLossHuman(15, 'inaccuracy')).toBe('Jugada óptima');
    expect(formatLossHuman(40, 'good')).toBe('Buena opción');
    expect(formatLossHuman(120, 'inaccuracy')).toBe('Cediste ~1.2 peones de ventaja');
    expect(formatLossHuman(255, 'mistake')).toBe('Cediste ~2.5 peones de ventaja');
    expect(formatLossHuman(5000, 'blunder')).toBe('Oportunidad decisiva perdida');
    expect(formatLossHuman(9500, 'blunder')).toBe('Oportunidad decisiva perdida');
  });
});
