import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { DrawShape } from 'chessground/draw';
import type { Color, Key } from 'chessground/types';
import type { Side } from '../contracts';

export interface BoardUpdateParams {
  fen: string;
  turn: Side;
  orientation: Side;
  dests: Map<string, string[]>;
  lastMove?: [string, string];
  check: boolean;
  interactive: boolean;
  showDests?: boolean;
}

function sideToColor(side: Side): Color {
  return side === 'w' ? 'white' : 'black';
}

function parseUciPair(uci: string | null): [Key, Key] | null {
  if (!uci || uci.length < 4) return null;
  const orig = uci.slice(0, 2) as Key;
  const dest = uci.slice(2, 4) as Key;
  if (!/^[a-h][1-8]$/.test(orig) || !/^[a-h][1-8]$/.test(dest)) {
    return null;
  }
  return [orig, dest];
}

export class BoardView {
  private readonly api: Api;
  private hintUci: string | null = null;
  private bestMoveUci: string | null = null;

  constructor(
    container: HTMLElement,
    private readonly onMove: (from: string, to: string) => void,
  ) {
    this.api = Chessground(container, {
      coordinates: true,
      orientation: 'white',
      turnColor: 'white',
      movable: {
        free: false,
        color: undefined,
        dests: new Map(),
        showDests: true,
        events: {
          after: (orig: Key, dest: Key) => {
            this.onMove(orig, dest);
          },
        },
      },
      premovable: {
        enabled: false,
      },
      animation: {
        enabled: true,
        duration: 220,
      },
      highlight: {
        lastMove: true,
        check: true,
      },
      drawable: {
        enabled: true,
        visible: true,
        autoShapes: [],
      },
    });
  }

  update(params: BoardUpdateParams): void {
    const turnColor = sideToColor(params.turn);
    const orientation = sideToColor(params.orientation);
    const movableColor: Color | undefined = params.interactive
      ? sideToColor(params.orientation)
      : undefined;

    this.api.set({
      fen: params.fen,
      orientation,
      turnColor,
      lastMove: params.lastMove
        ? ([params.lastMove[0] as Key, params.lastMove[1] as Key] as [Key, Key])
        : undefined,
      check: params.check ? turnColor : false,
      movable: {
        free: false,
        color: movableColor,
        dests: params.dests as Map<Key, Key[]>,
        showDests: params.showDests ?? true,
        events: {
          after: (orig: Key, dest: Key) => {
            this.onMove(orig, dest);
          },
        },
      },
    });
    this.syncArrows();
  }

  setHintArrow(uci: string | null): void {
    this.hintUci = uci;
    this.syncArrows();
  }

  setBestMoveArrow(uci: string | null): void {
    this.bestMoveUci = uci;
    this.syncArrows();
  }

  clearArrows(): void {
    this.hintUci = null;
    this.bestMoveUci = null;
    this.syncArrows();
  }

  redraw(): void {
    this.api.redrawAll();
  }

  dispose(): void {
    this.api.destroy();
  }

  private syncArrows(): void {
    const shapes: DrawShape[] = [];
    const bestPair = parseUciPair(this.bestMoveUci);
    if (bestPair) {
      shapes.push({
        orig: bestPair[0],
        dest: bestPair[1],
        brush: 'yellow',
      });
    }
    const hintPair = parseUciPair(this.hintUci);
    if (hintPair) {
      shapes.push({
        orig: hintPair[0],
        dest: hintPair[1],
        brush: 'green',
      });
    }
    this.api.setAutoShapes(shapes);
  }
}
