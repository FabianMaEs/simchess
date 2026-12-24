import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ASM_WORKER_FILE,
  DEFAULT_LOADER_FILE,
  StockfishEngine,
} from './stockfish';

type WorkerBehavior = (worker: MockWorker, command: string) => void;

class MockWorker {
  static instances: MockWorker[] = [];
  static onPostMessage: WorkerBehavior = () => {};

  readonly url: string;
  readonly sentCommands: string[] = [];
  terminated = false;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent<unknown>) => void) | null = null;

  constructor(url: string | URL) {
    this.url = String(url);
    MockWorker.instances.push(this);
  }

  postMessage(command: string): void {
    this.sentCommands.push(command);
    MockWorker.onPostMessage(this, command);
  }

  terminate(): void {
    this.terminated = true;
  }

  emitMessage(data: string): void {
    this.onmessage?.({ data } as MessageEvent<unknown>);
  }

  emitError(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }

  emitMessageError(): void {
    this.onmessageerror?.({} as MessageEvent<unknown>);
  }
}

describe('StockfishEngine initialization & fallback', () => {
  const originalWorker = globalThis.Worker;

  beforeEach(() => {
    MockWorker.instances = [];
    MockWorker.onPostMessage = () => {};
    vi.stubGlobal('Worker', MockWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    globalThis.Worker = originalWorker;
  });

  it('initializes with WASM loader without instantiating ASM fallback', async () => {
    MockWorker.onPostMessage = (worker, cmd) => {
      if (cmd === 'uci') queueMicrotask(() => worker.emitMessage('uciok'));
      if (cmd === 'isready') queueMicrotask(() => worker.emitMessage('readyok'));
    };

    const engine = new StockfishEngine();
    await engine.init();

    expect(MockWorker.instances).toHaveLength(1);
    expect(MockWorker.instances[0].url).toContain(`${DEFAULT_LOADER_FILE}#`);
    expect(MockWorker.instances[0].terminated).toBe(false);

    engine.dispose();
    expect(MockWorker.instances[0].terminated).toBe(true);
  });

  it('falls back to ASM.js worker when WASM worker emits onerror', async () => {
    MockWorker.onPostMessage = (worker, cmd) => {
      if (worker.url.includes(DEFAULT_LOADER_FILE)) {
        if (cmd === 'uci') {
          queueMicrotask(() => worker.emitError('WebAssembly compile failed'));
        }
        return;
      }

      if (cmd === 'uci') queueMicrotask(() => worker.emitMessage('uciok'));
      if (cmd === 'isready') queueMicrotask(() => worker.emitMessage('readyok'));
    };

    const engine = new StockfishEngine();
    await engine.init();

    expect(MockWorker.instances).toHaveLength(2);
    expect(MockWorker.instances[0].url).toContain(`${DEFAULT_LOADER_FILE}#`);
    expect(MockWorker.instances[0].terminated).toBe(true);
    expect(MockWorker.instances[1].url).toContain(DEFAULT_ASM_WORKER_FILE);
    expect(MockWorker.instances[1].url).not.toContain('#');
    expect(MockWorker.instances[1].terminated).toBe(false);

    engine.dispose();
  });

  it('falls back to ASM.js worker when WASM worker emits onmessageerror', async () => {
    MockWorker.onPostMessage = (worker, cmd) => {
      if (worker.url.includes(DEFAULT_LOADER_FILE)) {
        if (cmd === 'uci') {
          queueMicrotask(() => worker.emitMessageError());
        }
        return;
      }

      if (cmd === 'uci') queueMicrotask(() => worker.emitMessage('uciok'));
      if (cmd === 'isready') queueMicrotask(() => worker.emitMessage('readyok'));
    };

    const engine = new StockfishEngine();
    await engine.init();

    expect(MockWorker.instances).toHaveLength(2);
    expect(MockWorker.instances[0].terminated).toBe(true);
    expect(MockWorker.instances[1].url).toContain(DEFAULT_ASM_WORKER_FILE);

    engine.dispose();
  });

  it('rejects with diagnostic message containing both causes when WASM and ASM fail', async () => {
    MockWorker.onPostMessage = (worker, cmd) => {
      if (cmd === 'uci') {
        if (worker.url.includes(DEFAULT_LOADER_FILE)) {
          queueMicrotask(() => worker.emitError('WASM disabled'));
        } else {
          queueMicrotask(() => worker.emitError('ASM script 404'));
        }
      }
    };

    const engine = new StockfishEngine();
    await expect(engine.init()).rejects.toThrow(/WASM: WASM disabled \| ASM: ASM script 404/);

    expect(MockWorker.instances).toHaveLength(2);
    expect(MockWorker.instances[0].terminated).toBe(true);
    expect(MockWorker.instances[1].terminated).toBe(true);
  });
});
