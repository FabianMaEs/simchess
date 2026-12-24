import type {
  ActiveGameSnapshot,
  ColorChoice,
  Difficulty,
  EngineScore,
  GameEndReason,
  GameOutcome,
  RecordedMove,
  Side,
} from './contracts';
import { ChessGame } from './core/game';
import {
  clearAllHistory,
  loadActiveGame,
  loadAssistsEnabled,
  loadHistory,
  loadStats,
  recordFinishedGame,
  saveActiveGame,
  saveAssistsEnabled,
} from './core/storage';
import { classifyMove, formatScore, scoreToWinProbability } from './engine/eval';
import { StockfishEngine } from './engine/stockfish';
import { registerPwa } from './pwa';
import { AppUI } from './ui/app-ui';

const QUICK_EVAL_DEPTH = 8;
const PRIME_EVAL_DEPTH = 10;
const HINT_EVAL_DEPTH = 11;

type AppView = 'menu' | 'game' | 'stats';

interface AppHistoryState {
  view: AppView;
  depth: 0 | 1;
}

interface CachedEval {
  fen: string;
  score: EngineScore;
  bestMove: string | null;
}

function oppositeSide(side: Side): Side {
  return side === 'w' ? 'b' : 'w';
}

function findLastAnalyzedPlayerMove(moves: RecordedMove[], playerColor: Side): RecordedMove | null {
  for (let i = moves.length - 1; i >= 0; i -= 1) {
    const move = moves[i];
    if (move.side === playerColor && move.analysis) {
      return move;
    }
  }
  return null;
}

function shouldShowBestMoveArrow(quality: string): boolean {
  return quality === 'inaccuracy' || quality === 'mistake' || quality === 'blunder';
}

function formatEngineError(err: unknown): string {
  if (err instanceof Error && err.message) {
    const clean = err.message.replace(/\s+/g, ' ').trim();
    const shortReason = clean.length > 140 ? `${clean.slice(0, 137)}...` : clean;
    return `No se pudo iniciar Stockfish (${shortReason}). Recarga la página.`;
  }
  return 'Error inesperado del motor de ajedrez.';
}

function readHistoryState(): AppHistoryState | null {
  const raw = window.history.state;
  if (raw && typeof raw === 'object' && 'view' in raw && 'depth' in raw) {
    const candidate = raw as Partial<AppHistoryState>;
    if (
      (candidate.view === 'menu' || candidate.view === 'game' || candidate.view === 'stats') &&
      (candidate.depth === 0 || candidate.depth === 1)
    ) {
      return { view: candidate.view, depth: candidate.depth };
    }
  }
  return null;
}

function setDocumentTitle(view: AppView): void {
  if (view === 'game') {
    document.title = 'Partida · Ajedrez';
  } else if (view === 'stats') {
    document.title = 'Estadísticas · Ajedrez';
  } else {
    document.title = 'Ajedrez';
  }
}

function pushViewHistory(view: 'game' | 'stats', replace: boolean): void {
  const state: AppHistoryState = { view, depth: 1 };
  const current = readHistoryState();
  if (replace || (current && current.depth > 0)) {
    window.history.replaceState(state, '');
  } else {
    window.history.pushState(state, '');
  }
  setDocumentTitle(view);
}

const root = document.getElementById('app');
if (!root) {
  throw new Error('No se encontró el contenedor #app.');
}

const game = new ChessGame();
const engine = new StockfishEngine();
const pwa = registerPwa();

let gameSessionId = 0;
let engineInitPromise: Promise<void> | null = null;
let engineReady = false;
let isGameViewActive = false;
let isHandlingMove = false;
let cachedEval: CachedEval | null = null;
let lastDifficulty: Difficulty = 'club';
let lastColorChoice: ColorChoice = 'white';
let assistsEnabled = loadAssistsEnabled();

function updateEvalUI(score: EngineScore): void {
  ui.setEval(score, scoreToWinProbability(score), formatScore(score));
}

function syncBoard(interactive?: boolean): void {
  const snapshot = game.getSnapshot();
  const turn = game.getTurn();
  const gameOver = game.getGameOver();
  const allowMove =
    interactive !== undefined
      ? interactive
      : !gameOver && turn === snapshot.playerColor && !isHandlingMove;

  ui.updateBoard(
    {
      fen: snapshot.fen,
      turn,
      orientation: snapshot.playerColor,
      dests: allowMove ? game.getDests() : new Map(),
      showDests: assistsEnabled,
      lastMove: game.getLastMoveSquares(),
      check: assistsEnabled && game.isCheck(),
      interactive: allowMove,
    },
    snapshot.moves,
  );
}

function restoreFeedbackFromMoves(snapshot: ActiveGameSnapshot): void {
  const analyzed = findLastAnalyzedPlayerMove(snapshot.moves, snapshot.playerColor);
  if (analyzed?.analysis) {
    ui.setLastMoveFeedback(analyzed.analysis, analyzed);
    if (
      assistsEnabled &&
      shouldShowBestMoveArrow(analyzed.analysis.quality) &&
      analyzed.analysis.bestMoveUci
    ) {
      ui.setBestMoveArrow(analyzed.analysis.bestMoveUci);
    } else {
      ui.setBestMoveArrow(null);
    }
  } else {
    ui.setLastMoveFeedback(null);
    ui.setBestMoveArrow(null);
  }
}

function ensureEngineReady(): Promise<void> {
  if (engineReady) {
    return Promise.resolve();
  }
  if (!engineInitPromise) {
    engineInitPromise = engine
      .init()
      .then(() => {
        engineReady = true;
        if (isGameViewActive) {
          ui.setError(null);
        }
      })
      .catch((err) => {
        engineInitPromise = null;
        throw err;
      });
  }
  return engineInitPromise;
}

function cancelAndBumpSession(): number {
  engine.cancelCurrent();
  cachedEval = null;
  isHandlingMove = false;
  gameSessionId += 1;
  return gameSessionId;
}

function showMenuDirect(): void {
  cancelAndBumpSession();
  isGameViewActive = false;
  ui.setThinking(false);
  ui.setError(null);
  ui.showMenu(loadActiveGame());
  setDocumentTitle('menu');
}

function navigateBackToMenu(): void {
  const state = readHistoryState();
  if (state && state.depth > 0) {
    window.history.back();
    return;
  }
  window.history.replaceState({ view: 'menu', depth: 0 } satisfies AppHistoryState, '');
  showMenuDirect();
}

async function finishGame(
  session: number,
  outcome: GameOutcome,
  reason: GameEndReason,
): Promise<void> {
  if (session !== gameSessionId) return;

  engine.cancelCurrent();
  cachedEval = null;
  isHandlingMove = false;
  ui.setThinking(false);
  ui.setHintArrow(null);
  syncBoard(false);

  const record = game.toRecord(outcome, reason);
  const { stats } = recordFinishedGame(record);

  const action = await ui.showGameOverDialog({
    outcome,
    reason,
    moveCount: record.moveCount,
    stats,
  });

  if (session !== gameSessionId) return;

  if (action === 'rematch') {
    await startNewGameImmediate(lastColorChoice, lastDifficulty, true);
  } else {
    navigateBackToMenu();
  }
}

async function primePositionEval(session: number): Promise<void> {
  const fen = game.getFen();
  const turn = game.getTurn();
  if (game.getGameOver()) return;

  try {
    await ensureEngineReady();
    if (session !== gameSessionId || game.getFen() !== fen) return;

    const result = await engine.analyzePosition(fen, turn, PRIME_EVAL_DEPTH, (score) => {
      if (session === gameSessionId && game.getFen() === fen) {
        updateEvalUI(score);
      }
    });

    if (session !== gameSessionId || game.getFen() !== fen) return;
    if (!result.bestMove) return;

    cachedEval = { fen, score: result.score, bestMove: result.bestMove };
    game.setLastScore(result.score);
    saveActiveGame(game.toSnapshot());
    updateEvalUI(result.score);
  } catch (err) {
    if (session === gameSessionId && isGameViewActive) {
      ui.setError(formatEngineError(err));
    }
  }
}

async function runAiTurn(session: number): Promise<void> {
  const snapshot = game.getSnapshot();
  const aiColor = oppositeSide(snapshot.playerColor);
  const fen = snapshot.fen;

  if (game.getGameOver()) return;

  ui.setThinking(true);
  syncBoard(false);

  try {
    await ensureEngineReady();
    if (session !== gameSessionId || game.getFen() !== fen) return;

    const reply = await engine.getBestMoveForDifficulty(fen, aiColor, snapshot.difficulty);
    if (session !== gameSessionId || game.getFen() !== fen) return;

    if (reply.bestMove) {
      const applied = game.applyUciMove(reply.bestMove);
      if (applied) {
        game.setLastScore(reply.score);
        saveActiveGame(game.toSnapshot());
        updateEvalUI(reply.score);
      }
    }

    ui.setThinking(false);
    syncBoard();

    const over = game.getGameOver();
    if (over) {
      await finishGame(session, over.outcome, over.reason);
      return;
    }

    void primePositionEval(session);
  } catch (err) {
    if (session === gameSessionId) {
      ui.setThinking(false);
      syncBoard(false);
      ui.setError(formatEngineError(err));
    }
  }
}

async function evaluateAndReply(
  session: number,
  playerMove: RecordedMove,
  fenBefore: string,
  fenAfter: string,
  playerColor: Side,
  difficulty: Difficulty,
  preCached: CachedEval | null,
): Promise<void> {
  const aiColor = oppositeSide(playerColor);

  ui.setThinking(true);
  syncBoard(false);

  try {
    await ensureEngineReady();
    if (session !== gameSessionId || game.getFen() !== fenAfter) return;

    let scoreBefore: EngineScore;
    let bestMoveBefore: string | null;

    if (preCached && preCached.fen === fenBefore) {
      scoreBefore = preCached.score;
      bestMoveBefore = preCached.bestMove;
    } else {
      const beforeResult = await engine.analyzePosition(fenBefore, playerColor, QUICK_EVAL_DEPTH);
      if (session !== gameSessionId || game.getFen() !== fenAfter) return;
      scoreBefore = beforeResult.score;
      bestMoveBefore = beforeResult.bestMove;
    }

    const afterResult = await engine.analyzePosition(
      fenAfter,
      aiColor,
      QUICK_EVAL_DEPTH,
      (score) => {
        if (session === gameSessionId) {
          updateEvalUI(score);
        }
      },
    );
    if (session !== gameSessionId || game.getFen() !== fenAfter) return;

    const analysis = classifyMove(
      scoreBefore,
      afterResult.score,
      playerColor,
      playerMove.uci,
      bestMoveBefore,
    );
    game.attachAnalysis(playerMove.ply, analysis);
    game.setLastScore(afterResult.score);
    saveActiveGame(game.toSnapshot());

    updateEvalUI(afterResult.score);
    ui.setLastMoveFeedback(analysis, playerMove);
    if (
      assistsEnabled &&
      shouldShowBestMoveArrow(analysis.quality) &&
      analysis.bestMoveUci
    ) {
      ui.setBestMoveArrow(analysis.bestMoveUci);
    } else if (!assistsEnabled) {
      ui.setBestMoveArrow(null);
    }

    const reply = await engine.getBestMoveForDifficulty(fenAfter, aiColor, difficulty);
    if (session !== gameSessionId || game.getFen() !== fenAfter) return;

    if (reply.bestMove) {
      const applied = game.applyUciMove(reply.bestMove);
      if (applied) {
        saveActiveGame(game.toSnapshot());
      }
    }

    isHandlingMove = false;
    ui.setThinking(false);
    syncBoard();

    const over = game.getGameOver();
    if (over) {
      await finishGame(session, over.outcome, over.reason);
      return;
    }

    void primePositionEval(session);
  } catch (err) {
    if (session === gameSessionId) {
      isHandlingMove = false;
      ui.setThinking(false);
      syncBoard();
      ui.setError(formatEngineError(err));
    }
  }
}

async function startNewGameImmediate(
  colorChoice: ColorChoice,
  difficulty: Difficulty,
  replaceHistory: boolean = false,
): Promise<void> {
  const session = cancelAndBumpSession();
  lastColorChoice = colorChoice;
  lastDifficulty = difficulty;

  const snapshot = game.startNew(colorChoice, difficulty);
  saveActiveGame(snapshot);
  isGameViewActive = true;
  pushViewHistory('game', replaceHistory);
  ui.showGame(snapshot);
  updateEvalUI(snapshot.lastScore);
  syncBoard(game.getTurn() === snapshot.playerColor);

  try {
    await ensureEngineReady();
    if (session !== gameSessionId) return;
    await engine.newGame();
    if (session !== gameSessionId) return;
  } catch (err) {
    if (session === gameSessionId) {
      ui.setError(formatEngineError(err));
    }
    return;
  }

  if (game.getTurn() !== snapshot.playerColor) {
    await runAiTurn(session);
  } else {
    void primePositionEval(session);
  }
}

async function handleNewGame(colorChoice: ColorChoice, difficulty: Difficulty): Promise<void> {
  const existing = loadActiveGame();
  if (existing) {
    const confirmed = await ui.confirmOverwrite();
    if (!confirmed) return;
  }
  await startNewGameImmediate(colorChoice, difficulty, false);
}

async function handleContinueGame(fromPopState: boolean = false): Promise<void> {
  const saved = loadActiveGame();
  if (!saved) {
    if (fromPopState) {
      window.history.replaceState({ view: 'menu', depth: 0 } satisfies AppHistoryState, '');
    }
    showMenuDirect();
    return;
  }

  const session = cancelAndBumpSession();
  lastColorChoice = saved.colorChoice;
  lastDifficulty = saved.difficulty;

  game.restore(saved);
  const snapshot = game.toSnapshot();
  isGameViewActive = true;
  if (!fromPopState) {
    pushViewHistory('game', false);
  } else {
    setDocumentTitle('game');
  }
  ui.showGame(snapshot);
  updateEvalUI(snapshot.lastScore);
  restoreFeedbackFromMoves(snapshot);
  syncBoard();

  const over = game.getGameOver();
  if (over) {
    await finishGame(session, over.outcome, over.reason);
    return;
  }

  if (game.getTurn() !== snapshot.playerColor) {
    await runAiTurn(session);
  } else {
    void primePositionEval(session);
  }
}

async function handlePlayerMove(from: string, to: string): Promise<void> {
  if (!isGameViewActive || isHandlingMove) return;

  const snapshot = game.getSnapshot();
  if (game.getTurn() !== snapshot.playerColor || game.getGameOver()) {
    syncBoard();
    return;
  }

  const session = gameSessionId;
  let promotion: 'q' | 'r' | 'b' | 'n' | undefined;

  if (game.needsPromotion(from, to)) {
    const chosen = await ui.askPromotion(game.getTurn());
    if (session !== gameSessionId) return;
    if (!chosen) {
      syncBoard();
      return;
    }
    promotion = chosen;
  }

  const fenBefore = game.getFen();
  const preCached = cachedEval && cachedEval.fen === fenBefore ? cachedEval : null;

  const playerMove = game.tryMove(from, to, promotion);
  if (!playerMove) {
    syncBoard();
    return;
  }

  engine.cancelCurrent();
  cachedEval = null;
  isHandlingMove = true;
  ui.setHintArrow(null);
  ui.setBestMoveArrow(null);
  ui.setError(null);
  saveActiveGame(game.toSnapshot());

  const over = game.getGameOver();
  if (over) {
    await finishGame(session, over.outcome, over.reason);
    return;
  }

  await evaluateAndReply(
    session,
    playerMove,
    fenBefore,
    playerMove.fenAfter,
    snapshot.playerColor,
    snapshot.difficulty,
    preCached,
  );
}

async function handleHint(): Promise<void> {
  if (!assistsEnabled || !isGameViewActive || isHandlingMove) return;
  const snapshot = game.getSnapshot();
  const turn = game.getTurn();
  if (turn !== snapshot.playerColor || game.getGameOver()) return;

  const fen = snapshot.fen;
  const session = gameSessionId;

  if (cachedEval && cachedEval.fen === fen && cachedEval.bestMove) {
    ui.setHintArrow(cachedEval.bestMove);
    game.incrementHints();
    saveActiveGame(game.toSnapshot());
    return;
  }

  engine.cancelCurrent();
  ui.setThinking(true);
  try {
    await ensureEngineReady();
    if (session !== gameSessionId || game.getFen() !== fen) return;

    const result = await engine.analyzePosition(fen, turn, HINT_EVAL_DEPTH, (score) => {
      if (session === gameSessionId && game.getFen() === fen) {
        updateEvalUI(score);
      }
    });
    if (session !== gameSessionId || game.getFen() !== fen) return;

    if (result.bestMove) {
      cachedEval = { fen, score: result.score, bestMove: result.bestMove };
      game.setLastScore(result.score);
      game.incrementHints();
      saveActiveGame(game.toSnapshot());
      updateEvalUI(result.score);
      if (assistsEnabled) {
        ui.setHintArrow(result.bestMove);
      }
    }
  } catch (err) {
    if (session === gameSessionId) {
      ui.setError(formatEngineError(err));
    }
  } finally {
    if (session === gameSessionId) {
      ui.setThinking(false);
      syncBoard();
    }
  }
}

function handleUndo(): void {
  if (!isGameViewActive) return;

  const session = cancelAndBumpSession();
  ui.setThinking(false);
  ui.setError(null);

  const undone = game.undoLastTurn();
  if (!undone) {
    syncBoard();
    return;
  }

  const snapshot = game.toSnapshot();
  saveActiveGame(snapshot);
  ui.setHintArrow(null);
  restoreFeedbackFromMoves(snapshot);
  updateEvalUI(snapshot.lastScore);
  syncBoard(true);
  void primePositionEval(session);
}

async function handleResign(): Promise<void> {
  if (!isGameViewActive) return;

  const session = gameSessionId;
  const confirmed = await ui.confirmResign();
  if (!confirmed || session !== gameSessionId) return;

  const nextSession = cancelAndBumpSession();
  await finishGame(nextSession, 'loss', 'resignation');
}

function handleOpenStats(fromPopState: boolean = false): void {
  cancelAndBumpSession();
  isGameViewActive = false;
  ui.setThinking(false);
  ui.setError(null);
  if (!fromPopState) {
    pushViewHistory('stats', false);
  } else {
    setDocumentTitle('stats');
  }
  ui.showStats(loadStats(), loadHistory());
}

async function handleClearHistory(): Promise<void> {
  const confirmed = await ui.confirmClearHistory();
  if (!confirmed) return;
  clearAllHistory();
  ui.showStats(loadStats(), loadHistory());
}

function handleToggleAssists(enabled: boolean): void {
  assistsEnabled = enabled;
  saveAssistsEnabled(enabled);
  ui.setAssistsEnabled(enabled);
  if (!enabled) {
    ui.setHintArrow(null);
    ui.setBestMoveArrow(null);
  } else if (isGameViewActive) {
    restoreFeedbackFromMoves(game.getSnapshot());
  }
  if (isGameViewActive) {
    syncBoard();
  }
}

const ui = new AppUI(root, {
  onNewGame: (colorChoice, difficulty) => {
    void handleNewGame(colorChoice, difficulty);
  },
  onContinueGame: () => {
    void handleContinueGame(false);
  },
  onMove: (from, to) => {
    void handlePlayerMove(from, to);
  },
  onHint: () => {
    void handleHint();
  },
  onUndo: () => {
    handleUndo();
  },
  onResign: () => {
    void handleResign();
  },
  onBackToMenu: () => {
    navigateBackToMenu();
  },
  onOpenStats: () => {
    handleOpenStats(false);
  },
  onClearHistory: () => {
    void handleClearHistory();
  },
  onInstallApp: () => {
    void pwa.promptInstall();
  },
  onToggleAssists: (enabled) => {
    handleToggleAssists(enabled);
  },
});

ui.setAssistsEnabled(assistsEnabled);

pwa.onInstallAvailable((available) => {
  ui.setInstallAvailable(available);
});

window.addEventListener('popstate', (event) => {
  ui.closeAllDialogs();
  const state = event.state as Partial<AppHistoryState> | null;
  if (state?.view === 'stats') {
    handleOpenStats(true);
  } else if (state?.view === 'game') {
    void handleContinueGame(true);
  } else {
    showMenuDirect();
  }
});

// Arrancar en menú principal con depth=0 para que pulsar Atrás en Menú salga de la app
window.history.replaceState({ view: 'menu', depth: 0 } satisfies AppHistoryState, '');
setDocumentTitle('menu');
ui.showMenu(loadActiveGame());

// Precalentar Stockfish en segundo plano sin bloquear el arranque
void ensureEngineReady().catch(() => {
  // Se mostrará el error al iniciar/continuar una partida si sigue fallando
});

window.addEventListener('beforeunload', () => {
  engine.dispose();
  ui.dispose();
});
