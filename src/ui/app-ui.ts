import '../styles/tokens.css';
import '../styles/base.css';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';
import '../styles/board.css';
import '../styles/views.css';
import '../styles/dialogs.css';
import '../styles/toggletip.css';
import '../styles/transitions.css';

import {
  DIFFICULTIES,
  QUALITY_LABELS,
  type ActiveGameSnapshot,
  type ChessStats,
  type ColorChoice,
  type Difficulty,
  type EngineScore,
  type GameRecord,
  type MoveAnalysis,
  type MoveNotationMode,
  type RecordedMove,
  type Side,
} from '../contracts';
import { formatLossHuman, formatMoveHumanShort } from '../core/notation';
import { BoardView, type BoardUpdateParams } from './board-view';
import {
  NOTATION_TIP_TEXT,
  createConfirmDialog,
  createGameOverDialog,
  createHistoryViewerDialog,
  createPromotionDialog,
  renderMovesTable,
  type GameOverDialogParams,
  type PromotionPiece,
} from './dialogs';
import { MenuView } from './menu-view';
import { StatsView } from './stats-view';
import {
  getRenderedColorScheme,
  initializeThemeFromStorage,
  subscribeThemeChanges,
  toggleQuickColorScheme,
} from './theme';
import { createInfoToggletip, initToggletips } from './toggletip';

export type { BoardUpdateParams, GameOverDialogParams, PromotionPiece };

export interface AppUICallbacks {
  onNewGame: (colorChoice: ColorChoice, difficulty: Difficulty) => void;
  onContinueGame: () => void;
  onMove: (from: string, to: string) => void;
  onHint: () => void;
  onUndo: () => void;
  onResign: () => void;
  onBackToMenu: () => void;
  onOpenStats: () => void;
  onClearHistory: () => void;
  onInstallApp: () => void;
  onToggleAssists: (enabled: boolean) => void;
}

type ActiveView = 'menu' | 'game' | 'stats';

type ViewTransitionLike = {
  finished: Promise<void>;
};

type DocumentWithViewTransition = Document & {
  startViewTransition?: (update: () => void) => ViewTransitionLike;
};

const EVAL_TIP_TEXT =
  'Mide qué lado está mejor en «peones de ventaja»: +1.0 significa ventaja de un peón para blancas; −1.0 para negras; 0.0 es igualdad; M3 indica jaque mate forzado en 3 jugadas.';

const FEEDBACK_TIP_TEXT =
  'Muestra una lectura rápida de tu última jugada. «Ceder peones de ventaja» suele ser posición peor, no necesariamente una pieza perdida. Niveles: Mejor jugada, Buena, Imprecisión, Error y Error grave.';

const ASSISTS_TIP_TEXT =
  'Al desactivar las ayudas se ocultan las pistas, la barra de ventaja, la valoración de tus jugadas, los avisos de jaque y los puntos de casillas permitidas. Las reglas legales se siguen respetando.';

function createThemeIcon(rendered: 'light' | 'dark'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');

  if (rendered === 'dark') {
    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '4');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute(
      'd',
      'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41',
    );
    svg.append(circle, path);
  } else {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z');
    svg.appendChild(path);
  }
  return svg;
}

function defaultFormatScore(score: EngineScore): string {
  if (score.mate !== null) {
    return score.mate > 0 ? `M${score.mate}` : `-M${Math.abs(score.mate)}`;
  }
  const cp = score.cp ?? 0;
  const pawns = cp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return pawns > 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}

function defaultWinProbability(score: EngineScore): number {
  if (score.mate !== null) {
    return score.mate > 0 ? 100 : 0;
  }
  const cp = score.cp ?? 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

function evalCaptionText(score: EngineScore): string {
  if (score.mate !== null) {
    return score.mate > 0 ? 'Mate blancas' : 'Mate negras';
  }
  const cp = score.cp ?? 0;
  if (Math.abs(cp) < 35) return 'Igualado';
  return cp > 0 ? 'Ventaja blancas' : 'Ventaja negras';
}

export class AppUI {
  private readonly shell: HTMLDivElement;
  private readonly menuView: MenuView;
  private readonly statsView: StatsView;
  private readonly gameView: HTMLElement;
  private readonly gameHeading: HTMLHeadingElement;
  private readonly gameHeaderMeta: HTMLElement;
  private readonly themeToggleBtn: HTMLButtonElement;
  private readonly statusBannerMobile: HTMLElement;
  private readonly statusTextMobile: HTMLElement;
  private readonly statusBannerDesktop: HTMLElement;
  private readonly statusTextDesktop: HTMLElement;
  private readonly assistsBtnMobile: HTMLButtonElement;
  private readonly assistsBtnDesktop: HTMLButtonElement;
  private readonly boardMount: HTMLDivElement;
  private readonly evalRow: HTMLElement;
  private readonly evalBar: HTMLProgressElement;
  private readonly evalScoreEl: HTMLElement;
  private readonly evalCaptionEl: HTMLElement;
  private readonly feedbackChip: HTMLElement;
  private readonly feedbackBadge: HTMLElement;
  private readonly feedbackMoveEl: HTMLElement;
  private readonly feedbackLossEl: HTMLElement;
  private readonly controlsEl: HTMLElement;
  private readonly hintBtn: HTMLButtonElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly resignBtn: HTMLButtonElement;
  private readonly notationToggleBtn: HTMLButtonElement;
  private readonly movesScroll: HTMLElement;
  private readonly movesCountEl: HTMLElement;
  private readonly board: BoardView;

  private readonly promotionDialog: ReturnType<typeof createPromotionDialog>;
  private readonly overwriteDialog: ReturnType<typeof createConfirmDialog>;
  private readonly resignDialog: ReturnType<typeof createConfirmDialog>;
  private readonly clearHistoryDialog: ReturnType<typeof createConfirmDialog>;
  private readonly gameOverDialog: ReturnType<typeof createGameOverDialog>;
  private readonly historyViewerDialog: ReturnType<typeof createHistoryViewerDialog>;

  private currentView: ActiveView = 'menu';
  private installAvailable = false;
  private assistsEnabled = true;
  private notationMode: MoveNotationMode = 'san';
  private currentPlayerColor: Side = 'w';
  private currentTurn: Side = 'w';
  private currentCheck = false;
  private currentThinking = false;
  private currentError: string | null = null;
  private lastCanUndo = false;
  private lastMoves: RecordedMove[] = [];
  private unsubscribeTheme: () => void;

  constructor(
    private readonly root: HTMLElement,
    private readonly callbacks: AppUICallbacks,
  ) {
    initializeThemeFromStorage();
    initToggletips();

    this.shell = document.createElement('div');
    this.shell.className = 'app-shell';

    // Vistas
    this.menuView = new MenuView({
      onNewGame: (color, diff) => this.callbacks.onNewGame(color, diff),
      onContinueGame: () => this.callbacks.onContinueGame(),
      onOpenStats: () => this.callbacks.onOpenStats(),
      onInstallApp: () => this.callbacks.onInstallApp(),
      onThemeChanged: () => this.refreshThemeUI(),
    });

    this.statsView = new StatsView({
      onBackToMenu: () => this.callbacks.onBackToMenu(),
      onClearHistory: () => this.callbacks.onClearHistory(),
      onInspectGame: (record) => this.historyViewerDialog.open(record),
    });

    // Vista de partida
    this.gameView = document.createElement('main');
    this.gameView.className = 'view view-game';
    this.gameView.dataset.assists = 'on';

    const header = document.createElement('header');
    header.className = 'game-header';

    const headerLeft = document.createElement('div');
    headerLeft.className = 'game-header-left';

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'btn btn-ghost';
    backBtn.textContent = 'Menú';
    backBtn.addEventListener('click', () => this.callbacks.onBackToMenu());

    this.gameHeading = document.createElement('h1');
    this.gameHeading.className = 'game-heading';
    this.gameHeading.textContent = 'Ajedrez';
    this.gameHeading.setAttribute('tabindex', '-1');

    this.gameHeaderMeta = document.createElement('span');
    this.gameHeaderMeta.className = 'game-header-meta';

    headerLeft.append(backBtn, this.gameHeading, this.gameHeaderMeta);

    this.themeToggleBtn = document.createElement('button');
    this.themeToggleBtn.type = 'button';
    this.themeToggleBtn.className = 'btn btn-icon';
    this.themeToggleBtn.addEventListener('click', () => {
      toggleQuickColorScheme();
      this.refreshThemeUI();
    });

    header.append(headerLeft, this.themeToggleBtn);

    // Fila de estado + control de ayudas (móvil)
    const mobileStatusRow = document.createElement('div');
    mobileStatusRow.className = 'status-row game-status-mobile';
    const mobileStatus = this.createStatusBanner();
    this.statusBannerMobile = mobileStatus.banner;
    this.statusTextMobile = mobileStatus.text;
    const mobileAssists = this.createAssistsControl();
    this.assistsBtnMobile = mobileAssists.button;
    mobileStatusRow.append(mobileStatus.banner, mobileAssists.wrap);

    const layout = document.createElement('div');
    layout.className = 'game-layout';

    // Columna de tablero + evaluación
    const boardCol = document.createElement('section');
    boardCol.className = 'board-column';
    boardCol.setAttribute('aria-label', 'Tablero de ajedrez');

    const boardFrame = document.createElement('div');
    boardFrame.className = 'board-frame';
    this.boardMount = document.createElement('div');
    this.boardMount.className = 'board-mount';
    boardFrame.appendChild(this.boardMount);

    this.evalRow = document.createElement('div');
    this.evalRow.className = 'eval-row';
    this.evalScoreEl = document.createElement('span');
    this.evalScoreEl.className = 'eval-score';
    this.evalScoreEl.textContent = '0.0';

    this.evalBar = document.createElement('progress');
    this.evalBar.className = 'eval-bar';
    this.evalBar.max = 100;
    this.evalBar.value = 50;
    this.evalBar.setAttribute('aria-label', 'Evaluación de la posición');

    this.evalCaptionEl = document.createElement('span');
    this.evalCaptionEl.className = 'eval-caption';
    this.evalCaptionEl.textContent = 'Igualado';

    this.evalRow.append(
      this.evalScoreEl,
      this.evalBar,
      this.evalCaptionEl,
      createInfoToggletip({
        ariaLabel: 'Qué significa la barra de ventaja',
        text: EVAL_TIP_TEXT,
      }),
    );
    boardCol.append(boardFrame, this.evalRow);

    // Panel lateral
    const sideCol = document.createElement('aside');
    sideCol.className = 'game-side';

    const desktopStatusRow = document.createElement('div');
    desktopStatusRow.className = 'status-row game-status-desktop';
    const desktopStatus = this.createStatusBanner();
    this.statusBannerDesktop = desktopStatus.banner;
    this.statusTextDesktop = desktopStatus.text;
    const desktopAssists = this.createAssistsControl();
    this.assistsBtnDesktop = desktopAssists.button;
    desktopStatusRow.append(desktopStatus.banner, desktopAssists.wrap);

    // Chip de calidad del último movimiento
    this.feedbackChip = document.createElement('div');
    this.feedbackChip.className = 'feedback-chip';
    this.feedbackChip.setAttribute('aria-live', 'polite');

    const feedbackDetail = document.createElement('div');
    feedbackDetail.className = 'feedback-detail';
    this.feedbackMoveEl = document.createElement('span');
    this.feedbackMoveEl.className = 'feedback-move';
    this.feedbackLossEl = document.createElement('span');
    this.feedbackLossEl.textContent = 'Sin análisis todavía.';
    feedbackDetail.append(this.feedbackMoveEl, this.feedbackLossEl);

    const feedbackActions = document.createElement('div');
    feedbackActions.className = 'feedback-actions';
    this.feedbackBadge = document.createElement('span');
    this.feedbackBadge.className = 'badge-quality';
    this.feedbackBadge.hidden = true;
    feedbackActions.append(
      this.feedbackBadge,
      createInfoToggletip({
        ariaLabel: 'Qué significa la valoración de la jugada',
        text: FEEDBACK_TIP_TEXT,
      }),
    );
    this.feedbackChip.append(feedbackDetail, feedbackActions);

    // Controles de partida
    this.controlsEl = document.createElement('div');
    this.controlsEl.className = 'game-controls';
    this.controlsEl.dataset.assists = 'on';

    this.hintBtn = document.createElement('button');
    this.hintBtn.type = 'button';
    this.hintBtn.className = 'btn';
    this.hintBtn.textContent = 'Pista';
    this.hintBtn.addEventListener('click', () => this.callbacks.onHint());

    this.undoBtn = document.createElement('button');
    this.undoBtn.type = 'button';
    this.undoBtn.className = 'btn';
    this.undoBtn.textContent = 'Deshacer';
    this.undoBtn.addEventListener('click', () => this.callbacks.onUndo());

    this.resignBtn = document.createElement('button');
    this.resignBtn.type = 'button';
    this.resignBtn.className = 'btn btn-danger';
    this.resignBtn.textContent = 'Abandonar';
    this.resignBtn.addEventListener('click', () => this.callbacks.onResign());

    this.controlsEl.append(this.hintBtn, this.undoBtn, this.resignBtn);

    // Historial de jugadas
    const movesPanel = document.createElement('section');
    movesPanel.className = 'moves-panel';
    movesPanel.setAttribute('aria-label', 'Movimientos');

    const movesHeader = document.createElement('div');
    movesHeader.className = 'moves-header';

    const movesHeaderLeft = document.createElement('div');
    movesHeaderLeft.className = 'moves-header-left';
    const movesTitle = document.createElement('span');
    movesTitle.textContent = 'Jugadas';
    this.movesCountEl = document.createElement('span');
    this.movesCountEl.className = 'mono';
    this.movesCountEl.textContent = '0';
    movesHeaderLeft.append(movesTitle, this.movesCountEl);

    const movesHeaderRight = document.createElement('div');
    movesHeaderRight.className = 'moves-header-right';
    this.notationToggleBtn = document.createElement('button');
    this.notationToggleBtn.type = 'button';
    this.notationToggleBtn.className = 'notation-toggle';
    this.notationToggleBtn.textContent = 'Idioma normal';
    this.notationToggleBtn.addEventListener('click', () => {
      this.notationMode = this.notationMode === 'san' ? 'human' : 'san';
      this.notationToggleBtn.textContent =
        this.notationMode === 'san' ? 'Idioma normal' : 'Notación';
      this.renderMovesList();
    });

    movesHeaderRight.append(
      this.notationToggleBtn,
      createInfoToggletip({
        ariaLabel: 'Qué significan las letras de las jugadas',
        text: NOTATION_TIP_TEXT,
      }),
    );

    movesHeader.append(movesHeaderLeft, movesHeaderRight);

    this.movesScroll = document.createElement('div');
    this.movesScroll.className = 'moves-scroll';
    this.movesScroll.appendChild(renderMovesTable([], false));

    movesPanel.append(movesHeader, this.movesScroll);
    sideCol.append(desktopStatusRow, this.feedbackChip, this.controlsEl, movesPanel);

    layout.append(boardCol, sideCol);
    this.gameView.append(header, mobileStatusRow, layout);

    // Diálogos nativos
    this.promotionDialog = createPromotionDialog();
    this.overwriteDialog = createConfirmDialog({
      title: '¿Reemplazar partida?',
      body: 'Tienes una partida en curso. Si empiezas una nueva se perderá el progreso actual.',
      confirmLabel: 'Empezar nueva',
      danger: true,
    });
    this.resignDialog = createConfirmDialog({
      title: '¿Abandonar la partida?',
      body: 'Se registrará como derrota por abandono en tu historial.',
      confirmLabel: 'Abandonar',
      danger: true,
    });
    this.clearHistoryDialog = createConfirmDialog({
      title: '¿Borrar historial?',
      body: 'Se eliminarán todas las partidas guardadas y tus estadísticas volverán a cero.',
      confirmLabel: 'Borrar todo',
      danger: true,
    });
    this.gameOverDialog = createGameOverDialog();
    this.historyViewerDialog = createHistoryViewerDialog();

    // Estado inicial en menú
    this.shell.appendChild(this.menuView.element);
    this.root.replaceChildren(
      this.shell,
      this.promotionDialog.dialog,
      this.overwriteDialog.dialog,
      this.resignDialog.dialog,
      this.clearHistoryDialog.dialog,
      this.gameOverDialog.dialog,
      this.historyViewerDialog.dialog,
    );

    this.board = new BoardView(this.boardMount, (from, to) => {
      this.callbacks.onMove(from, to);
    });

    this.unsubscribeTheme = subscribeThemeChanges(() => {
      this.refreshThemeUI();
    });

    this.refreshThemeUI();
    this.setAssistsEnabled(true);
  }

  showMenu(activeGame: ActiveGameSnapshot | null): void {
    this.menuView.update(activeGame, this.installAvailable);
    this.navigateTo('menu', 'back');
  }

  showGame(snapshot: ActiveGameSnapshot): void {
    this.currentPlayerColor = snapshot.playerColor;
    this.currentError = null;
    const diffLabel = DIFFICULTIES[snapshot.difficulty]?.label ?? snapshot.difficulty;
    this.gameHeaderMeta.textContent = diffLabel;
    this.setMoves(snapshot.moves);
    this.setEval(snapshot.lastScore);
    this.setThinking(false);
    this.setLastMoveFeedback(null);
    this.board.clearArrows();
    this.navigateTo('game', 'forward');
    this.board.redraw();
  }

  showStats(stats: ChessStats, history: GameRecord[]): void {
    this.statsView.update(stats, history);
    const dir = this.currentView === 'menu' ? 'forward' : 'back';
    this.navigateTo('stats', dir);
  }

  updateBoard(params: BoardUpdateParams, moves?: RecordedMove[]): void {
    this.currentTurn = params.turn;
    this.currentCheck = params.check;
    this.currentPlayerColor = params.orientation;
    this.board.update({
      ...params,
      check: this.assistsEnabled && params.check,
      showDests: params.showDests ?? this.assistsEnabled,
    });
    if (moves) {
      this.setMoves(moves);
    }
    this.updateStatusDisplay();
    this.updateControlsDisabled();
  }

  setEval(score: EngineScore, winProbability?: number, formatted?: string): void {
    const prob = Math.max(0, Math.min(100, winProbability ?? defaultWinProbability(score)));
    this.evalBar.value = Math.round(prob);
    this.evalScoreEl.textContent = formatted ?? defaultFormatScore(score);
    this.evalCaptionEl.textContent = evalCaptionText(score);
  }

  setThinking(thinking: boolean): void {
    this.currentThinking = thinking;
    this.updateStatusDisplay();
    this.updateControlsDisabled();
  }

  setAssistsEnabled(enabled: boolean): void {
    this.assistsEnabled = enabled;
    const state = enabled ? 'on' : 'off';
    const label = enabled ? 'Ayudas: Sí' : 'Ayudas: No';
    this.gameView.dataset.assists = state;
    this.controlsEl.dataset.assists = state;

    for (const btn of [this.assistsBtnMobile, this.assistsBtnDesktop]) {
      btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      btn.textContent = label;
    }

    this.evalRow.hidden = !enabled;
    this.feedbackChip.hidden = !enabled;
    this.hintBtn.hidden = !enabled;

    if (!enabled) {
      this.board.clearArrows();
    }

    this.renderMovesList();
    this.updateStatusDisplay();
    this.updateControlsDisabled();
  }

  setLastMoveFeedback(analysis: MoveAnalysis | null, move?: RecordedMove | null): void {
    if (!analysis) {
      this.feedbackMoveEl.textContent = '';
      this.feedbackLossEl.textContent = 'Sin análisis todavía.';
      this.feedbackBadge.hidden = true;
      delete this.feedbackBadge.dataset.quality;
      return;
    }

    this.feedbackMoveEl.textContent = move ? formatMoveHumanShort(move) : '';
    this.feedbackLossEl.textContent = formatLossHuman(analysis.cpLoss, analysis.quality);
    this.feedbackBadge.textContent = QUALITY_LABELS[analysis.quality];
    this.feedbackBadge.dataset.quality = analysis.quality;
    this.feedbackBadge.hidden = false;
  }

  setHintArrow(uci: string | null): void {
    this.board.setHintArrow(this.assistsEnabled ? uci : null);
  }

  setBestMoveArrow(uci: string | null): void {
    this.board.setBestMoveArrow(this.assistsEnabled ? uci : null);
  }

  setError(message: string | null): void {
    this.currentError = message;
    this.updateStatusDisplay();
  }

  closeAllDialogs(): void {
    this.promotionDialog.close();
    this.overwriteDialog.close();
    this.resignDialog.close();
    this.clearHistoryDialog.close();
    this.gameOverDialog.close();
    this.historyViewerDialog.close();
  }

  showGameOverDialog(params: GameOverDialogParams): Promise<'rematch' | 'menu'> {
    return this.gameOverDialog.open(params);
  }

  askPromotion(side: Side): Promise<PromotionPiece | null> {
    return this.promotionDialog.open(side);
  }

  confirmOverwrite(): Promise<boolean> {
    return this.overwriteDialog.open();
  }

  confirmResign(): Promise<boolean> {
    return this.resignDialog.open();
  }

  confirmClearHistory(): Promise<boolean> {
    return this.clearHistoryDialog.open();
  }

  setInstallAvailable(available: boolean): void {
    this.installAvailable = available;
    this.menuView.setInstallAvailable(available);
  }

  refreshThemeUI(): void {
    this.menuView.refreshTheme();
    const rendered = getRenderedColorScheme();
    const nextLabel = rendered === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';
    this.themeToggleBtn.setAttribute('aria-label', nextLabel);
    this.themeToggleBtn.title = nextLabel;
    this.themeToggleBtn.replaceChildren(createThemeIcon(rendered));
  }

  dispose(): void {
    this.closeAllDialogs();
    this.unsubscribeTheme();
    this.board.dispose();
  }

  private setMoves(moves: RecordedMove[]): void {
    this.lastMoves = moves;
    this.lastCanUndo = moves.length >= (this.currentPlayerColor === 'w' ? 1 : 2);
    const fullMoves = Math.ceil(moves.length / 2);
    this.movesCountEl.textContent = String(fullMoves);
    this.renderMovesList();
    this.movesScroll.scrollTop = this.movesScroll.scrollHeight;
  }

  private renderMovesList(): void {
    this.movesScroll.replaceChildren(
      renderMovesTable(this.lastMoves, true, {
        notationMode: this.notationMode,
        showQuality: this.assistsEnabled,
        hideCheckSymbols: !this.assistsEnabled,
      }),
    );
  }

  private updateControlsDisabled(): void {
    const isPlayerTurn = this.currentTurn === this.currentPlayerColor && !this.currentThinking;
    this.hintBtn.disabled = !this.assistsEnabled || !isPlayerTurn;
    this.undoBtn.disabled = !this.lastCanUndo;
    this.resignBtn.disabled = false;
  }

  private updateStatusDisplay(): void {
    let text: string;
    let state: string;
    const showCheck = this.assistsEnabled && this.currentCheck;

    if (this.currentError) {
      text = this.currentError;
      state = 'error';
    } else if (this.currentThinking) {
      text = 'Stockfish está pensando…';
      state = 'thinking';
    } else if (this.currentTurn === this.currentPlayerColor) {
      text = showCheck ? 'Tu turno · Jaque' : 'Tu turno';
      state = showCheck ? 'check' : 'player';
    } else {
      text = showCheck ? 'Turno de Stockfish · Jaque' : 'Turno de Stockfish';
      state = showCheck ? 'check' : 'opponent';
    }

    for (const [banner, el] of [
      [this.statusBannerMobile, this.statusTextMobile],
      [this.statusBannerDesktop, this.statusTextDesktop],
    ] as const) {
      banner.dataset.state = state;
      el.textContent = text;
    }
  }

  private createStatusBanner(): {
    banner: HTMLDivElement;
    text: HTMLSpanElement;
  } {
    const banner = document.createElement('div');
    banner.className = 'status-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');

    const main = document.createElement('div');
    main.className = 'status-main';
    const dot = document.createElement('span');
    dot.className = 'status-dot';
    dot.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = 'Tu turno';
    main.append(dot, text);
    banner.appendChild(main);
    return { banner, text };
  }

  private createAssistsControl(): {
    wrap: HTMLDivElement;
    button: HTMLButtonElement;
  } {
    const wrap = document.createElement('div');
    wrap.className = 'assists-control';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn assists-toggle';
    button.setAttribute('aria-pressed', this.assistsEnabled ? 'true' : 'false');
    button.textContent = this.assistsEnabled ? 'Ayudas: Sí' : 'Ayudas: No';
    button.addEventListener('click', () => {
      const next = !this.assistsEnabled;
      this.callbacks.onToggleAssists(next);
    });

    wrap.append(
      button,
      createInfoToggletip({
        ariaLabel: 'Qué cambian las ayudas',
        text: ASSISTS_TIP_TEXT,
      }),
    );

    return { wrap, button };
  }

  private navigateTo(view: ActiveView, dir: 'forward' | 'back'): void {
    const targetElement =
      view === 'menu'
        ? this.menuView.element
        : view === 'game'
          ? this.gameView
          : this.statsView.element;

    const focusTarget = (): void => {
      if (view === 'menu') {
        this.menuView.focusHeading();
      } else if (view === 'game') {
        this.gameHeading.focus({ preventScroll: true });
      } else {
        this.statsView.focusHeading();
      }
    };

    const swapDom = (): void => {
      this.currentView = view;
      this.shell.replaceChildren(targetElement);
    };

    if (this.shell.firstElementChild === targetElement) {
      focusTarget();
      return;
    }

    document.documentElement.dataset.navDir = dir;
    const doc = document as DocumentWithViewTransition;
    if (typeof doc.startViewTransition === 'function') {
      const transition = doc.startViewTransition(swapDom);
      transition.finished
        .catch(() => undefined)
        .finally(() => {
          if (view === 'game') {
            this.board.redraw();
          }
          focusTarget();
        });
    } else {
      swapDom();
      if (view === 'game') {
        this.board.redraw();
      }
      focusTarget();
    }
  }
}
