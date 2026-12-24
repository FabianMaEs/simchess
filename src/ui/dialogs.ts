import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import {
  DIFFICULTIES,
  QUALITY_LABELS,
  REASON_LABELS,
  type ChessStats,
  type GameEndReason,
  type GameOutcome,
  type GameRecord,
  type HistoryViewMode,
  type MoveNotationMode,
  type RecordedMove,
  type Side,
} from '../contracts';
import { formatMoveHuman, stripCheckSymbols } from '../core/notation';
import { createInfoToggletip } from './toggletip';

export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

export interface GameOverDialogParams {
  outcome: GameOutcome;
  reason: GameEndReason;
  stats: ChessStats;
  moveCount: number;
}

export interface RenderMovesOptions {
  notationMode?: MoveNotationMode;
  showQuality?: boolean;
  hideCheckSymbols?: boolean;
  activePly?: number;
  onSelectPly?: (ply: number) => void;
}

const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const REPLAY_INTERVAL_MS = 1100;

export const NOTATION_TIP_TEXT =
  'N o C = Caballo, B o A = Alfil, R o T = Torre, Q o D = Dama, K o R = Rey. Los peones no llevan letra. «x» indica captura, «+» jaque, «#» jaque mate y «O-O» enroque.';

let cachedSupportsDiscrete: boolean | null = null;
let dialogCounter = 0;

function nextDialogId(prefix: string): string {
  dialogCounter += 1;
  return `${prefix}-${dialogCounter}`;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Comprueba soporte de `transition-behavior: allow-discrete` usando
 * una clase CSS (sin tocar estilos inline).
 */
function supportsDisplayTransition(): boolean {
  if (cachedSupportsDiscrete !== null) {
    return cachedSupportsDiscrete;
  }
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
    if (!CSS.supports('transition-behavior', 'allow-discrete')) {
      cachedSupportsDiscrete = false;
      return false;
    }
  }
  const probe = document.createElement('div');
  probe.className = 'transition-probe';
  probe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(probe);
  const computed = window.getComputedStyle(probe);
  const behavior = (computed as CSSStyleDeclaration & { transitionBehavior?: string })
    .transitionBehavior;
  probe.remove();
  cachedSupportsDiscrete = behavior === 'allow-discrete';
  return cachedSupportsDiscrete;
}

function attachBackdropDismiss(
  dialog: HTMLDialogElement,
  onDismiss: () => void,
): void {
  dialog.setAttribute('closedby', 'any');
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const isInside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!isInside) {
      onDismiss();
    }
  });
}

function openDialogModal(dialog: HTMLDialogElement): void {
  dialog.removeAttribute('data-closing');
  dialog.returnValue = '';
  if (!dialog.open) {
    dialog.showModal();
  }
}

function closeDialogModal(dialog: HTMLDialogElement, returnValue = ''): void {
  if (!dialog.open) {
    dialog.returnValue = '';
    return;
  }
  const finalize = (): void => {
    dialog.removeAttribute('data-closing');
    if (dialog.open) {
      dialog.close(returnValue);
    }
    dialog.returnValue = '';
  };

  if (prefersReducedMotion() || supportsDisplayTransition()) {
    finalize();
    return;
  }

  dialog.setAttribute('data-closing', '');
  let done = false;
  const onEnd = (): void => {
    if (done) return;
    done = true;
    dialog.removeEventListener('transitionend', onEnd);
    finalize();
  };
  dialog.addEventListener('transitionend', onEnd);
  window.setTimeout(onEnd, 220);
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function parseUciPair(uci: string | null): [Key, Key] | undefined {
  if (!uci || uci.length < 4) return undefined;
  const orig = uci.slice(0, 2) as Key;
  const dest = uci.slice(2, 4) as Key;
  if (!/^[a-h][1-8]$/.test(orig) || !/^[a-h][1-8]$/.test(dest)) {
    return undefined;
  }
  return [orig, dest];
}

function createPieceSvg(piece: PromotionPiece, side: Side): SVGSVGElement {
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', '0 0 45 45');
  svg.setAttribute('class', 'promo-piece-svg');
  svg.setAttribute('aria-hidden', 'true');

  const fill = side === 'w' ? '#f6f2e8' : '#2a2824';
  const stroke = side === 'w' ? '#1f1e1b' : '#eceae4';

  const makePath = (d: string, extraFill = fill, strokeWidth = '1.8'): SVGPathElement => {
    const p = document.createElementNS(svgNs, 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', extraFill);
    p.setAttribute('stroke', stroke);
    p.setAttribute('stroke-width', strokeWidth);
    p.setAttribute('stroke-linejoin', 'round');
    p.setAttribute('stroke-linecap', 'round');
    return p;
  };

  if (piece === 'q') {
    svg.append(
      makePath('M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z'),
      makePath('M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z'),
    );
  } else if (piece === 'r') {
    svg.append(
      makePath('M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5'),
      makePath('M34 14l-3 3H14l-3-3M31 17v12.5H14V17M31 29.5l1.5 2.5h-20l1.5-2.5'),
    );
  } else if (piece === 'b') {
    svg.append(
      makePath('M9 36c3.4-1 10.1.4 13.5-2 3.4 2.4 10.1 1 13.5 2 0 0 1.6.5 3 2-.7 1-1.6 1-3 .5-3.4-1-10.1.5-13.5-1-3.4 1.5-10.1 0-13.5 1-1.4.5-2.3.5-3-.5 1.4-2 3-2 3-2z'),
      makePath('M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z'),
      makePath('M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z'),
    );
  } else {
    svg.append(
      makePath('M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21'),
      makePath('M24 18c.4 2.9-5.6 7.4-8 9-3 2-2.8 4.3-5 4-1-.9 1.4-3 0-3-1 0 .2 1.2-1 2-1 0-4 1-4-4 0-2 6-12 6-12s1.9-1.9 2-3.5c-.7-1-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.8-2 2.5-3c1 0 1 3 1 3'),
    );
  }
  return svg;
}

export function createConfirmDialog(options: {
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
}): { dialog: HTMLDialogElement; open: () => Promise<boolean>; close: () => void } {
  const titleId = nextDialogId('confirm-title');
  const dialog = createEl('dialog');
  dialog.setAttribute('aria-labelledby', titleId);

  const content = createEl('div', 'dialog-content');
  const header = createEl('div', 'dialog-header');
  const title = createEl('h2', 'dialog-title', options.title);
  title.id = titleId;
  header.appendChild(title);

  const body = createEl('p', 'dialog-body', options.body);
  const actions = createEl('div', 'dialog-actions');

  const cancelBtn = createEl('button', 'btn', options.cancelLabel ?? 'Cancelar');
  cancelBtn.type = 'button';
  cancelBtn.setAttribute('autofocus', '');

  const confirmBtn = createEl(
    'button',
    options.danger ? 'btn btn-danger' : 'btn btn-primary',
    options.confirmLabel,
  );
  confirmBtn.type = 'button';

  actions.append(cancelBtn, confirmBtn);
  content.append(header, body, actions);
  dialog.appendChild(content);

  let resolver: ((confirmed: boolean) => void) | null = null;
  const finish = (value: boolean): void => {
    const r = resolver;
    resolver = null;
    closeDialogModal(dialog, value ? 'confirm' : 'cancel');
    if (r) r(value);
  };

  cancelBtn.addEventListener('click', () => finish(false));
  confirmBtn.addEventListener('click', () => finish(true));
  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    finish(false);
  });
  attachBackdropDismiss(dialog, () => finish(false));

  return {
    dialog,
    open: () =>
      new Promise<boolean>((resolve) => {
        resolver = resolve;
        openDialogModal(dialog);
      }),
    close: () => {
      if (dialog.open || resolver) {
        finish(false);
      }
    },
  };
}

export function createPromotionDialog(): {
  dialog: HTMLDialogElement;
  open: (side: Side) => Promise<PromotionPiece | null>;
  close: () => void;
} {
  const titleId = nextDialogId('promo-title');
  const dialog = createEl('dialog');
  dialog.setAttribute('aria-labelledby', titleId);

  const content = createEl('div', 'dialog-content');
  const header = createEl('div', 'dialog-header');
  const title = createEl('h2', 'dialog-title', 'Coronación');
  title.id = titleId;
  const desc = createEl('p', 'dialog-body', 'Elige la pieza para coronar el peón.');
  header.append(title, desc);

  const grid = createEl('div', 'promo-grid');
  const pieces: Array<{ code: PromotionPiece; label: string }> = [
    { code: 'q', label: 'Dama' },
    { code: 'r', label: 'Torre' },
    { code: 'b', label: 'Alfil' },
    { code: 'n', label: 'Caballo' },
  ];

  const buttons = new Map<PromotionPiece, HTMLButtonElement>();
  let resolver: ((piece: PromotionPiece | null) => void) | null = null;

  const finish = (piece: PromotionPiece | null): void => {
    const r = resolver;
    resolver = null;
    closeDialogModal(dialog, piece ?? '');
    if (r) r(piece);
  };

  for (const item of pieces) {
    const btn = createEl('button', 'promo-btn');
    btn.type = 'button';
    if (item.code === 'q') {
      btn.setAttribute('autofocus', '');
    }
    btn.addEventListener('click', () => finish(item.code));
    buttons.set(item.code, btn);
    grid.appendChild(btn);
  }

  const actions = createEl('div', 'dialog-actions');
  const cancelBtn = createEl('button', 'btn btn-ghost', 'Cancelar');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => finish(null));
  actions.appendChild(cancelBtn);

  content.append(header, grid, actions);
  dialog.appendChild(content);

  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    finish(null);
  });
  attachBackdropDismiss(dialog, () => finish(null));

  return {
    dialog,
    open: (side: Side) =>
      new Promise<PromotionPiece | null>((resolve) => {
        for (const item of pieces) {
          const btn = buttons.get(item.code);
          if (!btn) continue;
          btn.replaceChildren(
            createPieceSvg(item.code, side),
            createEl('span', undefined, item.label),
          );
        }
        resolver = resolve;
        openDialogModal(dialog);
      }),
    close: () => {
      if (dialog.open || resolver) {
        finish(null);
      }
    },
  };
}

function outcomeHeading(outcome: GameOutcome): string {
  if (outcome === 'win') return 'Victoria';
  if (outcome === 'loss') return 'Derrota';
  return 'Tablas';
}

export function createGameOverDialog(): {
  dialog: HTMLDialogElement;
  open: (params: GameOverDialogParams) => Promise<'rematch' | 'menu'>;
  close: () => void;
} {
  const titleId = nextDialogId('gameover-title');
  const dialog = createEl('dialog');
  dialog.setAttribute('aria-labelledby', titleId);

  const content = createEl('div', 'dialog-content');
  const header = createEl('div', 'dialog-header');
  const title = createEl('h2', 'dialog-title');
  title.id = titleId;
  const reasonEl = createEl('p', 'dialog-body');
  header.append(title, reasonEl);

  const statsGrid = createEl('div', 'dialog-stats-grid');
  const makeBox = (label: string): { box: HTMLDivElement; value: HTMLSpanElement } => {
    const box = createEl('div', 'dialog-stat-box');
    const lbl = createEl('span', 'dialog-stat-label', label);
    const value = createEl('span', 'dialog-stat-value', '0');
    box.append(lbl, value);
    return { box, value };
  };

  const movesBox = makeBox('Jugadas');
  const recordBox = makeBox('Balance (V / D / T)');
  const streakBox = makeBox('Racha actual');
  const totalBox = makeBox('Partidas');
  statsGrid.append(movesBox.box, recordBox.box, streakBox.box, totalBox.box);

  const actions = createEl('div', 'dialog-actions');
  const menuBtn = createEl('button', 'btn', 'Menú');
  menuBtn.type = 'button';
  menuBtn.setAttribute('autofocus', '');

  const rematchBtn = createEl('button', 'btn btn-primary', 'Revancha');
  rematchBtn.type = 'button';

  actions.append(menuBtn, rematchBtn);
  content.append(header, statsGrid, actions);
  dialog.appendChild(content);

  let resolver: ((choice: 'rematch' | 'menu') => void) | null = null;
  const finish = (choice: 'rematch' | 'menu'): void => {
    const r = resolver;
    resolver = null;
    closeDialogModal(dialog, choice);
    if (r) r(choice);
  };

  menuBtn.addEventListener('click', () => finish('menu'));
  rematchBtn.addEventListener('click', () => finish('rematch'));
  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    finish('menu');
  });

  return {
    dialog,
    open: (params: GameOverDialogParams) =>
      new Promise<'rematch' | 'menu'>((resolve) => {
        title.textContent = outcomeHeading(params.outcome);
        reasonEl.textContent = REASON_LABELS[params.reason];
        const fullMoves = Math.ceil(params.moveCount / 2);
        movesBox.value.textContent = String(fullMoves);
        recordBox.value.textContent = `${params.stats.wins} / ${params.stats.losses} / ${params.stats.draws}`;
        streakBox.value.textContent = String(params.stats.currentWinStreak);
        totalBox.value.textContent = String(params.stats.total);
        resolver = resolve;
        openDialogModal(dialog);
      }),
    close: () => {
      if (dialog.open || resolver) {
        finish('menu');
      }
    },
  };
}

function buildQualityDot(move: RecordedMove): HTMLSpanElement {
  const dot = createEl('span', 'quality-dot');
  if (move.analysis) {
    dot.dataset.quality = move.analysis.quality;
    const label = QUALITY_LABELS[move.analysis.quality];
    dot.setAttribute('role', 'img');
    dot.setAttribute('aria-label', label);
    dot.title = label;
  }
  return dot;
}

export function renderMovesTable(
  moves: RecordedMove[],
  highlightLast: boolean,
  options?: RenderMovesOptions,
): HTMLElement {
  if (moves.length === 0) {
    return createEl('p', 'moves-empty', 'Sin movimientos registrados.');
  }

  const notationMode: MoveNotationMode = options?.notationMode ?? 'san';
  const showQuality = options?.showQuality ?? true;
  const hideCheckSymbols = options?.hideCheckSymbols ?? false;
  const onSelectPly = options?.onSelectPly;
  const activePly = options?.activePly ?? (highlightLast ? moves.length : -1);

  if (notationMode === 'human') {
    const list = createEl('ol', 'moves-human-list');
    for (let i = 0; i < moves.length; i += 1) {
      const move = moves[i];
      const ply = i + 1;
      const li = createEl('li', 'move-human-row');
      if (ply === activePly) {
        li.classList.add('move-current');
      }

      const rawText = formatMoveHuman(move);
      const displayText = hideCheckSymbols
        ? rawText.replace(/\s*\(jaque\)$/, '')
        : rawText;
      const numLabel = `${Math.floor(i / 2) + 1}${move.side === 'w' ? '.' : '…'}`;

      const numSpan = createEl('span', 'move-human-num', numLabel);
      const textSpan = createEl('span', 'move-human-text', displayText);

      if (onSelectPly) {
        const btn = createEl('button', 'move-human-btn');
        btn.type = 'button';
        btn.append(numSpan, textSpan);
        if (showQuality && move.analysis) {
          btn.appendChild(buildQualityDot(move));
        }
        btn.addEventListener('click', () => onSelectPly(ply));
        li.appendChild(btn);
      } else {
        li.append(numSpan, textSpan);
        if (showQuality && move.analysis) {
          li.appendChild(buildQualityDot(move));
        }
      }
      list.appendChild(li);
    }
    return list;
  }

  const table = createEl('table', 'moves-table');
  const tbody = createEl('tbody');

  for (let i = 0; i < moves.length; i += 2) {
    const whiteMove = moves[i];
    const blackMove = moves[i + 1];
    const tr = createEl('tr');

    const numTd = createEl('td', 'move-num', `${Math.floor(i / 2) + 1}.`);
    tr.appendChild(numTd);

    const buildMoveCell = (move: RecordedMove | undefined, ply: number): HTMLTableCellElement => {
      const td = createEl('td');
      if (!move) return td;
      if (ply === activePly) {
        td.classList.add('move-current');
      }
      const sanText = hideCheckSymbols ? stripCheckSymbols(move.san) : move.san;

      if (onSelectPly) {
        const btn = createEl('button', 'move-cell-btn');
        btn.type = 'button';
        btn.appendChild(createEl('span', undefined, sanText));
        if (showQuality && move.analysis) {
          btn.appendChild(buildQualityDot(move));
        }
        btn.addEventListener('click', () => onSelectPly(ply));
        td.appendChild(btn);
      } else {
        const wrap = createEl('span', 'move-cell-inner');
        wrap.appendChild(createEl('span', undefined, sanText));
        if (showQuality && move.analysis) {
          wrap.appendChild(buildQualityDot(move));
        }
        td.appendChild(wrap);
      }
      return td;
    };

    tr.appendChild(buildMoveCell(whiteMove, i + 1));
    tr.appendChild(buildMoveCell(blackMove, i + 2));
    tbody.appendChild(tr);
  }

  table.appendChild(tbody);
  return table;
}

export function createHistoryViewerDialog(): {
  dialog: HTMLDialogElement;
  open: (record: GameRecord) => void;
  close: () => void;
} {
  const titleId = nextDialogId('viewer-title');
  const dialog = createEl('dialog', 'dialog-wide');
  dialog.setAttribute('aria-labelledby', titleId);

  const content = createEl('div', 'dialog-content');
  const header = createEl('div', 'dialog-header');
  const title = createEl('h2', 'dialog-title');
  title.id = titleId;

  const meta = createEl('div', 'viewer-meta');
  header.append(title, meta);

  // Selector de 3 modos
  const modeGroup = createEl('div', 'viewer-mode-group');
  modeGroup.setAttribute('role', 'group');
  modeGroup.setAttribute('aria-label', 'Vista del historial');

  const modeDefs: Array<{ mode: HistoryViewMode; label: string }> = [
    { mode: 'board', label: 'Juego' },
    { mode: 'board-move', label: 'Juego y jugada' },
    { mode: 'moves', label: 'Movimientos' },
  ];
  const modeButtons = new Map<HistoryViewMode, HTMLButtonElement>();
  for (const def of modeDefs) {
    const btn = createEl('button', 'viewer-mode-btn', def.label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', def.mode === 'board' ? 'true' : 'false');
    btn.addEventListener('click', () => setMode(def.mode));
    modeButtons.set(def.mode, btn);
    modeGroup.appendChild(btn);
  }

  // Sección de tablero + controles + slider
  const boardSection = createEl('div', 'viewer-board-section');
  const replayFrame = createEl('div', 'replay-board-frame');
  const replayMount = createEl('div', 'replay-board-mount');
  replayFrame.appendChild(replayMount);

  const moveStrip = createEl('div', 'replay-move-strip');
  moveStrip.setAttribute('aria-live', 'polite');
  const moveStripTop = createEl('div', 'replay-move-top');
  const moveStripMeta = createEl('div', 'replay-move-meta');
  const moveStripNum = createEl('span');
  const moveStripSan = createEl('span', 'replay-move-san');
  moveStripMeta.append(moveStripNum, moveStripSan);
  const moveStripBadge = createEl('span', 'badge-quality');
  moveStripBadge.hidden = true;
  moveStripTop.append(moveStripMeta, moveStripBadge);
  const moveStripDesc = createEl('p', 'replay-move-desc');
  moveStrip.append(moveStripTop, moveStripDesc);

  const sliderRow = createEl('div', 'replay-slider-row');
  const stepLabel = createEl('span', 'replay-step-label', 'Inicio');
  const slider = createEl('input', 'replay-slider');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '0';
  slider.step = '1';
  slider.value = '0';
  slider.setAttribute('aria-label', 'Avanzar o retroceder en la partida');
  sliderRow.append(slider, stepLabel);

  const controls = createEl('div', 'replay-controls');
  const startBtn = createEl('button', 'btn', '|<');
  startBtn.type = 'button';
  startBtn.setAttribute('aria-label', 'Ir al inicio');

  const prevBtn = createEl('button', 'btn', '<');
  prevBtn.type = 'button';
  prevBtn.setAttribute('aria-label', 'Jugada anterior');

  const playBtn = createEl('button', 'btn btn-primary', 'Reproducir');
  playBtn.type = 'button';

  const nextBtn = createEl('button', 'btn', '>');
  nextBtn.type = 'button';
  nextBtn.setAttribute('aria-label', 'Jugada siguiente');

  const endBtn = createEl('button', 'btn', '>|');
  endBtn.type = 'button';
  endBtn.setAttribute('aria-label', 'Ir al final');

  controls.append(startBtn, prevBtn, playBtn, nextBtn, endBtn);
  boardSection.append(replayFrame, moveStrip, sliderRow, controls);

  // Sección de movimientos
  const movesSection = createEl('div', 'viewer-moves-section');
  const movesBar = createEl('div', 'viewer-moves-bar');
  const movesBarLeft = createEl('div', 'inline-info-label');
  const notationToggleBtn = createEl('button', 'notation-toggle', 'Idioma normal');
  notationToggleBtn.type = 'button';
  movesBarLeft.append(
    notationToggleBtn,
    createInfoToggletip({
      ariaLabel: 'Qué significan las letras de las jugadas',
      text: NOTATION_TIP_TEXT,
    }),
  );
  movesBar.appendChild(movesBarLeft);

  const movesWrap = createEl('div', 'viewer-moves-wrap');
  movesSection.append(movesBar, movesWrap);

  const actions = createEl('div', 'dialog-actions');
  const closeBtn = createEl('button', 'btn btn-primary', 'Cerrar');
  closeBtn.type = 'button';
  closeBtn.setAttribute('autofocus', '');
  actions.appendChild(closeBtn);

  content.append(header, modeGroup, boardSection, movesSection, actions);
  dialog.appendChild(content);

  // Instancia Chessground en solo lectura
  const replayBoard: Api = Chessground(replayMount, {
    viewOnly: true,
    coordinates: true,
    orientation: 'white',
    fen: INITIAL_FEN,
    animation: {
      enabled: true,
      duration: 220,
    },
    highlight: {
      lastMove: true,
      check: false,
    },
  });

  let activeRecord: GameRecord | null = null;
  let notationMode: MoveNotationMode = 'san';
  let currentPly = 0;
  let playTimer: number | null = null;

  const stopPlayback = (): void => {
    if (playTimer !== null) {
      window.clearInterval(playTimer);
      playTimer = null;
    }
    playBtn.textContent = 'Reproducir';
  };

  const renderMovesList = (): void => {
    if (!activeRecord) return;
    notationToggleBtn.textContent = notationMode === 'san' ? 'Idioma normal' : 'Notación';
    movesWrap.replaceChildren(
      renderMovesTable(activeRecord.moves, false, {
        notationMode,
        showQuality: true,
        activePly: currentPly,
        onSelectPly: (ply) => {
          stopPlayback();
          currentPly = ply;
          setMode('board-move');
          renderReplayState();
        },
      }),
    );
  };

  const renderReplayState = (): void => {
    if (!activeRecord) return;
    const total = activeRecord.moves.length;
    const move = currentPly > 0 ? activeRecord.moves[currentPly - 1] : null;
    const fen = move ? move.fenAfter : INITIAL_FEN;
    const lastMove = move ? parseUciPair(move.uci) : undefined;
    const orientation = activeRecord.playerColor === 'w' ? 'white' : 'black';

    replayBoard.set({
      fen,
      orientation,
      lastMove,
    });

    slider.max = String(total);
    slider.value = String(currentPly);

    if (!move) {
      stepLabel.textContent = 'Inicio';
      slider.setAttribute('aria-valuetext', 'Posición inicial');
      moveStripNum.textContent = 'Posición inicial';
      moveStripSan.textContent = '';
      moveStripDesc.textContent = 'Usa los controles para avanzar en la partida.';
      moveStripBadge.hidden = true;
      delete moveStripBadge.dataset.quality;
    } else {
      const fullNum = Math.floor((currentPly - 1) / 2) + 1;
      const sideMark = move.side === 'w' ? '.' : '…';
      const humanDesc = formatMoveHuman(move);
      stepLabel.textContent = `Jugada ${currentPly} / ${total}`;
      slider.setAttribute('aria-valuetext', `Jugada ${currentPly}: ${humanDesc}`);
      moveStripNum.textContent = `${fullNum}${sideMark}`;
      moveStripSan.textContent = move.san;
      moveStripDesc.textContent = humanDesc;

      if (move.analysis) {
        moveStripBadge.textContent = QUALITY_LABELS[move.analysis.quality];
        moveStripBadge.dataset.quality = move.analysis.quality;
        moveStripBadge.hidden = false;
      } else {
        moveStripBadge.hidden = true;
        delete moveStripBadge.dataset.quality;
      }
    }

    startBtn.disabled = currentPly <= 0;
    prevBtn.disabled = currentPly <= 0;
    nextBtn.disabled = currentPly >= total;
    endBtn.disabled = currentPly >= total;
    playBtn.disabled = total === 0;
  };

  const setMode = (mode: HistoryViewMode): void => {
    if (mode === 'moves') {
      stopPlayback();
    }
    for (const [m, btn] of modeButtons.entries()) {
      btn.setAttribute('aria-pressed', m === mode ? 'true' : 'false');
    }
    const showingBoard = mode !== 'moves';
    boardSection.hidden = !showingBoard;
    moveStrip.hidden = mode !== 'board-move';
    movesSection.hidden = showingBoard;

    if (mode === 'moves') {
      renderMovesList();
    } else if (dialog.open) {
      window.requestAnimationFrame(() => replayBoard.redrawAll());
    }
  };

  const startPlayback = (): void => {
    if (!activeRecord || activeRecord.moves.length === 0) return;
    if (playTimer !== null) {
      stopPlayback();
      return;
    }
    if (currentPly >= activeRecord.moves.length) {
      currentPly = 0;
      renderReplayState();
    }
    playBtn.textContent = 'Pausa';
    playTimer = window.setInterval(() => {
      if (!activeRecord || !dialog.open) {
        stopPlayback();
        return;
      }
      if (currentPly >= activeRecord.moves.length) {
        stopPlayback();
        return;
      }
      currentPly += 1;
      renderReplayState();
      if (currentPly >= activeRecord.moves.length) {
        stopPlayback();
      }
    }, REPLAY_INTERVAL_MS);
  };

  startBtn.addEventListener('click', () => {
    stopPlayback();
    currentPly = 0;
    renderReplayState();
  });

  prevBtn.addEventListener('click', () => {
    stopPlayback();
    currentPly = Math.max(0, currentPly - 1);
    renderReplayState();
  });

  nextBtn.addEventListener('click', () => {
    if (!activeRecord) return;
    stopPlayback();
    currentPly = Math.min(activeRecord.moves.length, currentPly + 1);
    renderReplayState();
  });

  endBtn.addEventListener('click', () => {
    if (!activeRecord) return;
    stopPlayback();
    currentPly = activeRecord.moves.length;
    renderReplayState();
  });

  playBtn.addEventListener('click', () => startPlayback());

  slider.addEventListener('input', () => {
    stopPlayback();
    currentPly = Number.parseInt(slider.value, 10) || 0;
    renderReplayState();
  });

  notationToggleBtn.addEventListener('click', () => {
    notationMode = notationMode === 'san' ? 'human' : 'san';
    renderMovesList();
  });

  const close = (): void => {
    stopPlayback();
    closeDialogModal(dialog);
  };

  closeBtn.addEventListener('click', close);
  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    close();
  });
  dialog.addEventListener('close', () => stopPlayback());
  attachBackdropDismiss(dialog, close);

  return {
    dialog,
    open: (record: GameRecord) => {
      stopPlayback();
      activeRecord = record;
      currentPly = record.moves.length;

      const outcomeText = outcomeHeading(record.outcome);
      title.textContent = `${outcomeText} · ${REASON_LABELS[record.reason]}`;
      const colorLabel = record.playerColor === 'w' ? 'Blancas' : 'Negras';
      const diffLabel = DIFFICULTIES[record.difficulty]?.label ?? record.difficulty;
      const fullMoves = Math.ceil(record.moveCount / 2);
      const moveText = fullMoves === 1 ? '1 jugada' : `${fullMoves} jugadas`;
      const dateStr = new Date(record.finishedAt).toLocaleDateString('es-ES', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });

      meta.replaceChildren(
        createEl('span', undefined, `${colorLabel} · ${diffLabel}`),
        createEl('span', undefined, moveText),
        createEl('span', undefined, dateStr),
      );

      setMode('board');
      renderReplayState();
      renderMovesList();
      openDialogModal(dialog);
      window.requestAnimationFrame(() => replayBoard.redrawAll());
    },
    close: () => {
      stopPlayback();
      if (dialog.open) {
        close();
      }
    },
  };
}
