import {
  DIFFICULTIES,
  REASON_LABELS,
  type ChessStats,
  type GameEndReason,
  type GameOutcome,
  type GameRecord,
} from '../contracts';
import { createInfoToggletip } from './toggletip';

const REASON_TIPS: Partial<Record<GameEndReason, string>> = {
  stalemate: 'El jugador al que le toca mover no está en jaque, pero no tiene ningún movimiento legal. Termina en tablas.',
  insufficient_material: 'No quedan piezas suficientes en el tablero para dar jaque mate (por ejemplo, rey contra rey).',
  threefold_repetition: 'La misma posición se repitió tres veces con el mismo jugador al turno. Termina en tablas.',
  fifty_move_rule: 'Pasaron 50 jugadas seguidas de ambos lados sin capturas ni movimientos de peón. Termina en tablas.',
};

export interface StatsViewCallbacks {
  onBackToMenu: () => void;
  onClearHistory: () => void;
  onInspectGame: (record: GameRecord) => void;
}

const REASON_ORDER: GameEndReason[] = [
  'checkmate',
  'resignation',
  'stalemate',
  'insufficient_material',
  'threefold_repetition',
  'fifty_move_rule',
  'draw_agreement',
];

function outcomeLabel(outcome: GameOutcome): string {
  if (outcome === 'win') return 'Victoria';
  if (outcome === 'loss') return 'Derrota';
  return 'Tablas';
}

export class StatsView {
  readonly element: HTMLElement;
  private readonly heading: HTMLHeadingElement;
  private readonly metricsValues: Record<string, HTMLElement> = {};
  private readonly reasonList: HTMLElement;
  private readonly historyList: HTMLElement;
  private readonly clearBtn: HTMLButtonElement;

  constructor(private readonly callbacks: StatsViewCallbacks) {
    this.element = document.createElement('main');
    this.element.className = 'view view-stats';

    const header = document.createElement('header');
    header.className = 'stats-header';

    const headerLeft = document.createElement('div');
    headerLeft.className = 'stats-header-left';

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'btn btn-ghost';
    backBtn.textContent = 'Menú';
    backBtn.addEventListener('click', () => this.callbacks.onBackToMenu());

    this.heading = document.createElement('h1');
    this.heading.textContent = 'Estadísticas';
    this.heading.setAttribute('tabindex', '-1');

    headerLeft.append(backBtn, this.heading);
    header.appendChild(headerLeft);

    // Métricas principales
    const metricsGrid = document.createElement('section');
    metricsGrid.className = 'metrics-grid';
    metricsGrid.setAttribute('aria-label', 'Resumen numérico');

    const metricDefs = [
      { key: 'total', label: 'Partidas' },
      { key: 'wins', label: 'Victorias' },
      { key: 'losses', label: 'Derrotas' },
      { key: 'draws', label: 'Tablas' },
      { key: 'currentWinStreak', label: 'Racha actual' },
      { key: 'bestWinStreak', label: 'Mejor racha' },
    ];

    for (const def of metricDefs) {
      const card = document.createElement('div');
      card.className = 'metric-card';
      const label = document.createElement('span');
      label.className = 'metric-label';
      label.textContent = def.label;
      const value = document.createElement('span');
      value.className = 'metric-value';
      value.textContent = '0';
      card.append(label, value);
      metricsGrid.appendChild(card);
      this.metricsValues[def.key] = value;
    }

    // Desglose por motivo
    const reasonCard = document.createElement('section');
    reasonCard.className = 'section-card';
    const reasonTitle = document.createElement('h2');
    reasonTitle.textContent = 'Desglose por motivo';
    this.reasonList = document.createElement('div');
    this.reasonList.className = 'reason-list';
    reasonCard.append(reasonTitle, this.reasonList);

    // Historial
    const historyCard = document.createElement('section');
    historyCard.className = 'section-card';
    const historyTitle = document.createElement('h2');
    historyTitle.textContent = 'Historial de partidas';
    this.historyList = document.createElement('div');
    this.historyList.className = 'history-list';
    historyCard.append(historyTitle, this.historyList);

    // Acción de borrado
    const footer = document.createElement('footer');
    footer.className = 'stats-footer';
    this.clearBtn = document.createElement('button');
    this.clearBtn.type = 'button';
    this.clearBtn.className = 'btn btn-danger';
    this.clearBtn.textContent = 'Borrar historial';
    this.clearBtn.addEventListener('click', () => this.callbacks.onClearHistory());
    footer.appendChild(this.clearBtn);

    this.element.append(header, metricsGrid, reasonCard, historyCard, footer);
  }

  update(stats: ChessStats, history: GameRecord[]): void {
    this.metricsValues.total.textContent = String(stats.total);
    this.metricsValues.wins.textContent = String(stats.wins);
    this.metricsValues.losses.textContent = String(stats.losses);
    this.metricsValues.draws.textContent = String(stats.draws);
    this.metricsValues.currentWinStreak.textContent = String(stats.currentWinStreak);
    this.metricsValues.bestWinStreak.textContent = String(stats.bestWinStreak);

    // Desglose por motivo
    this.reasonList.replaceChildren();
    const maxCount = Math.max(
      1,
      ...REASON_ORDER.map((r) => stats.byReason[r] ?? 0),
    );
    const hasAnyReason = REASON_ORDER.some((r) => (stats.byReason[r] ?? 0) > 0);
    if (!hasAnyReason) {
      const empty = document.createElement('p');
      empty.className = 'moves-empty';
      empty.textContent = 'Todavía no hay partidas terminadas.';
      this.reasonList.appendChild(empty);
    } else {
      for (const reason of REASON_ORDER) {
        const count = stats.byReason[reason] ?? 0;
        if (count === 0) continue;

        const row = document.createElement('div');
        row.className = 'reason-row';

        const lbl = document.createElement('span');
        lbl.className = 'reason-label inline-info-label';
        lbl.appendChild(document.createTextNode(REASON_LABELS[reason]));
        const tipText = REASON_TIPS[reason];
        if (tipText) {
          lbl.appendChild(
            createInfoToggletip({
              ariaLabel: `Qué significa ${REASON_LABELS[reason]}`,
              text: tipText,
            }),
          );
        }

        const cnt = document.createElement('span');
        cnt.className = 'reason-count';
        cnt.textContent = String(count);

        const bar = document.createElement('progress');
        bar.className = 'reason-bar';
        bar.max = maxCount;
        bar.value = count;
        bar.setAttribute('aria-label', `${REASON_LABELS[reason]}: ${count}`);

        row.append(lbl, cnt, bar);
        this.reasonList.appendChild(row);
      }
    }

    // Lista de historial
    this.historyList.replaceChildren();
    if (history.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'moves-empty';
      empty.textContent = 'El historial está vacío.';
      this.historyList.appendChild(empty);
      this.clearBtn.disabled = true;
    } else {
      this.clearBtn.disabled = false;
      for (const record of history) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'history-item';
        btn.addEventListener('click', () => this.callbacks.onInspectGame(record));

        const main = document.createElement('div');
        main.className = 'history-main';

        const title = document.createElement('div');
        title.className = 'history-title';

        const badge = document.createElement('span');
        badge.className = 'outcome-badge';
        badge.dataset.outcome = record.outcome;
        badge.textContent = outcomeLabel(record.outcome);

        const reasonSpan = document.createElement('span');
        reasonSpan.textContent = REASON_LABELS[record.reason];
        title.append(badge, reasonSpan);

        const colorLabel = record.playerColor === 'w' ? 'Blancas' : 'Negras';
        const diffLabel = DIFFICULTIES[record.difficulty]?.label ?? record.difficulty;
        const fullMoves = Math.ceil(record.moveCount / 2);
        const moveText = fullMoves === 1 ? '1 jugada' : `${fullMoves} jugadas`;
        const dateStr = new Date(record.finishedAt).toLocaleDateString('es-ES', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });

        const meta = document.createElement('span');
        meta.className = 'history-meta';
        meta.textContent = `${colorLabel} · ${diffLabel} · ${moveText} · ${dateStr}`;

        main.append(title, meta);

        const actionLabel = document.createElement('span');
        actionLabel.className = 'history-meta';
        actionLabel.textContent = 'Ver';

        btn.append(main, actionLabel);
        this.historyList.appendChild(btn);
      }
    }
  }

  focusHeading(): void {
    this.heading.focus({ preventScroll: true });
  }
}
