import { DIFFICULTIES, type Difficulty, type EngineScore, type Side } from '../contracts';
import { parseUciInfoLine } from './eval';
import {
  cmdGo,
  cmdIsReady,
  cmdPositionFen,
  cmdQuit,
  cmdSetSkillLevel,
  cmdStop,
  cmdUci,
  cmdUciNewGame,
  parseBestMoveLine,
} from './uci';

export interface EngineSearchResult {
  bestMove: string | null;
  score: EngineScore;
}

export const DEFAULT_WORKER_FILE = 'stockfish-19-lite-single.js';
export const DEFAULT_LOADER_FILE = 'stockfish-loader.js';
export const DEFAULT_ASM_WORKER_FILE = 'stockfish-19-asm.js';

const NEUTRAL_SCORE: EngineScore = { cp: 0, mate: null };
const INIT_TIMEOUT_MS = 15000;
const ASM_INIT_TIMEOUT_MS = 20000;
const READY_TIMEOUT_MS = 10000;
const CANCEL_SETTLE_TIMEOUT_MS = 2000;

interface ActiveSearch {
  sideToMove: Side;
  cancelled: boolean;
  lastScore: EngineScore;
  lastDepth: number;
  onUpdate?: (score: EngineScore) => void;
  settleTimer: ReturnType<typeof setTimeout> | null;
  finish: (result: EngineSearchResult) => void;
}

interface LineWaiter {
  predicate: (line: string) => boolean;
  resolve: (line: string) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

function buildWorkerUrl(workerFile: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const wasmFile = workerFile.replace(/\.js$/i, '.wasm');
  if (typeof window !== 'undefined' && window.location?.href) {
    const engineDir = new URL(`${normalizedBase}engine/`, window.location.href).href;
    const wasmUrl = `${engineDir}${wasmFile}`;
    return `${engineDir}${DEFAULT_LOADER_FILE}#${encodeURIComponent(wasmUrl)}`;
  }
  return `${normalizedBase}engine/${DEFAULT_LOADER_FILE}`;
}

function buildDirectWorkerUrl(file: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  if (typeof window !== 'undefined' && window.location?.href) {
    const engineDir = new URL(`${normalizedBase}engine/`, window.location.href).href;
    return `${engineDir}${file}`;
  }
  return `${normalizedBase}engine/${file}`;
}

export class StockfishEngine {
  private readonly workerFile: string;
  private readonly asmFallbackFile: string;
  private worker: Worker | null = null;
  private initialized = false;
  private disposed = false;
  private lastSkillLevel: number | null = null;
  private queue: Promise<void> = Promise.resolve();
  private activeSearch: ActiveSearch | null = null;
  private waiter: LineWaiter | null = null;

  constructor(
    workerFile: string = DEFAULT_WORKER_FILE,
    asmFallbackFile: string = DEFAULT_ASM_WORKER_FILE,
  ) {
    this.workerFile = workerFile;
    this.asmFallbackFile = asmFallbackFile;
  }

  init(): Promise<void> {
    if (this.disposed) {
      return Promise.reject(new Error('StockfishEngine has been disposed.'));
    }

    return this.enqueue(async () => {
      if (this.disposed) {
        throw new Error('StockfishEngine has been disposed.');
      }

      if (this.initialized && this.worker) {
        return;
      }

      try {
        await this.initWorker(buildWorkerUrl(this.workerFile), INIT_TIMEOUT_MS);
      } catch (wasmErr) {
        if (this.disposed) {
          throw wasmErr;
        }
        const wasmMsg = wasmErr instanceof Error ? wasmErr.message : String(wasmErr);
        try {
          await this.initWorker(buildDirectWorkerUrl(this.asmFallbackFile), ASM_INIT_TIMEOUT_MS);
        } catch (asmErr) {
          const asmMsg = asmErr instanceof Error ? asmErr.message : String(asmErr);
          throw new Error(`WASM: ${wasmMsg} | ASM: ${asmMsg}`);
        }
      }
    });
  }

  private async initWorker(url: string, timeoutMs: number): Promise<void> {
    this.assertActive();
    const worker = new Worker(url);
    this.worker = worker;

    let fatalInitError: Error | null = null;
    const recordFatal = (err: Error) => {
      if (!this.initialized && !fatalInitError) {
        fatalInitError = err;
      }
      this.failPending(err);
    };

    worker.onmessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data !== 'string') {
        return;
      }
      const lines = event.data.split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (line.length > 0) {
          this.handleLine(line);
        }
      }
    };

    worker.onerror = (event: ErrorEvent) => {
      const message = event?.message || 'Stockfish worker failed to load.';
      recordFatal(new Error(message));
    };

    worker.onmessageerror = () => {
      recordFatal(new Error('Stockfish worker message error.'));
    };

    try {
      if (fatalInitError) throw fatalInitError;
      await this.sendAndWait(cmdUci(), (line) => line === 'uciok', timeoutMs);
      if (fatalInitError) throw fatalInitError;
      await this.sendAndWait(cmdIsReady(), (line) => line === 'readyok', READY_TIMEOUT_MS);
      if (fatalInitError) throw fatalInitError;
      this.initialized = true;
      this.lastSkillLevel = null;
    } catch (err) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
      if (this.worker === worker) {
        this.worker = null;
      }
      this.initialized = false;
      throw err;
    }
  }

  newGame(): Promise<void> {
    return this.enqueue(async () => {
      this.assertActive();
      await this.ensureReady();
      this.send(cmdUciNewGame());
      await this.sendAndWait(cmdIsReady(), (line) => line === 'readyok', READY_TIMEOUT_MS);
      this.lastSkillLevel = null;
    });
  }

  analyzePosition(
    fen: string,
    sideToMove: Side,
    depth: number = 12,
    onUpdate?: (score: EngineScore) => void,
  ): Promise<EngineSearchResult> {
    return this.enqueue(async () => {
      this.assertActive();
      await this.ensureReady();
      await this.applySkillLevel(20);
      this.send(cmdPositionFen(fen));
      return this.runSearch(cmdGo({ depth }), sideToMove, onUpdate);
    });
  }

  getBestMoveForDifficulty(
    fen: string,
    sideToMove: Side,
    difficulty: Difficulty,
  ): Promise<EngineSearchResult> {
    const config = DIFFICULTIES[difficulty];
    return this.enqueue(async () => {
      this.assertActive();
      await this.ensureReady();
      await this.applySkillLevel(config.skillLevel);
      this.send(cmdPositionFen(fen));
      return this.runSearch(
        cmdGo({ depth: config.depth, moveTimeMs: config.moveTimeMs }),
        sideToMove,
      );
    });
  }

  cancelCurrent(): void {
    const search = this.activeSearch;
    if (!search || search.cancelled) {
      return;
    }

    search.cancelled = true;
    this.send(cmdStop());

    if (search.settleTimer === null) {
      search.settleTimer = setTimeout(() => {
        if (this.activeSearch === search) {
          this.activeSearch = null;
          search.finish({ bestMove: null, score: search.lastScore });
        }
      }, CANCEL_SETTLE_TIMEOUT_MS);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    const search = this.activeSearch;
    this.activeSearch = null;
    if (search) {
      if (search.settleTimer !== null) {
        clearTimeout(search.settleTimer);
      }
      search.cancelled = true;
      search.finish({ bestMove: null, score: search.lastScore });
    }

    this.failWaiter(new Error('StockfishEngine has been disposed.'));

    if (this.worker) {
      try {
        this.worker.postMessage(cmdQuit());
      } catch {
        // Ignore postMessage failures during teardown.
      }
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.onmessageerror = null;
      this.worker.terminate();
      this.worker = null;
    }

    this.initialized = false;
  }

  private assertActive(): void {
    if (this.disposed) {
      throw new Error('StockfishEngine has been disposed.');
    }
  }

  private async ensureReady(): Promise<void> {
    if (!this.initialized || !this.worker) {
      throw new Error('StockfishEngine is not initialized. Call init() first.');
    }
  }

  private async applySkillLevel(level: number): Promise<void> {
    const clamped = Math.max(0, Math.min(20, Math.round(level)));
    if (this.lastSkillLevel === clamped) {
      return;
    }

    this.send(cmdSetSkillLevel(clamped));
    await this.sendAndWait(cmdIsReady(), (line) => line === 'readyok', READY_TIMEOUT_MS);
    this.lastSkillLevel = clamped;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const resultPromise = this.queue.then(task, task);
    this.queue = resultPromise.then(
      () => undefined,
      () => undefined,
    );
    return resultPromise;
  }

  private send(command: string): void {
    if (this.worker && !this.disposed) {
      this.worker.postMessage(command);
    }
  }

  private sendAndWait(
    command: string,
    predicate: (line: string) => boolean,
    timeoutMs: number,
  ): Promise<string> {
    this.failWaiter(new Error('Superseded UCI waiter.'));

    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.waiter?.resolve === resolve) {
          this.waiter = null;
        }
        reject(new Error(`Timed out waiting for UCI response to "${command}".`));
      }, timeoutMs);

      this.waiter = { predicate, resolve, reject, timer };
      this.send(command);
    });
  }

  private runSearch(
    goCommand: string,
    sideToMove: Side,
    onUpdate?: (score: EngineScore) => void,
  ): Promise<EngineSearchResult> {
    return new Promise<EngineSearchResult>((resolve) => {
      let settled = false;
      const finish = (result: EngineSearchResult) => {
        if (settled) {
          return;
        }
        settled = true;
        resolve(result);
      };

      const search: ActiveSearch = {
        sideToMove,
        cancelled: false,
        lastScore: { ...NEUTRAL_SCORE },
        lastDepth: -1,
        onUpdate,
        settleTimer: null,
        finish,
      };

      this.activeSearch = search;
      this.send(goCommand);
    });
  }

  private handleLine(line: string): void {
    if (this.waiter && this.waiter.predicate(line)) {
      const activeWaiter = this.waiter;
      this.waiter = null;
      if (activeWaiter.timer !== null) {
        clearTimeout(activeWaiter.timer);
      }
      activeWaiter.resolve(line);
      return;
    }

    const search = this.activeSearch;
    if (!search) {
      return;
    }

    if (line.startsWith('info ')) {
      if (search.cancelled) {
        return;
      }
      const parsed = parseUciInfoLine(line, search.sideToMove);
      if (parsed && parsed.depth >= search.lastDepth) {
        search.lastDepth = parsed.depth;
        search.lastScore = parsed.score;
        search.onUpdate?.(parsed.score);
      }
      return;
    }

    if (line.startsWith('bestmove ')) {
      const parsedBest = parseBestMoveLine(line);
      if (search.settleTimer !== null) {
        clearTimeout(search.settleTimer);
      }
      this.activeSearch = null;

      if (search.cancelled) {
        search.finish({ bestMove: null, score: search.lastScore });
        return;
      }

      search.finish({
        bestMove: parsedBest?.bestMove ?? null,
        score: search.lastScore,
      });
    }
  }

  private failWaiter(error: Error): void {
    if (!this.waiter) {
      return;
    }
    const current = this.waiter;
    this.waiter = null;
    if (current.timer !== null) {
      clearTimeout(current.timer);
    }
    current.reject(error);
  }

  private failPending(error: Error): void {
    this.failWaiter(error);

    const search = this.activeSearch;
    if (search) {
      this.activeSearch = null;
      if (search.settleTimer !== null) {
        clearTimeout(search.settleTimer);
      }
      search.finish({ bestMove: null, score: search.lastScore });
    }
  }
}
