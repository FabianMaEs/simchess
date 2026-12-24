import {
  DIFFICULTIES,
  type ActiveGameSnapshot,
  type ColorChoice,
  type Difficulty,
  type ThemePreference,
} from '../contracts';
import {
  applyThemePreference,
  getStoredThemePreference,
  getSystemColorScheme,
} from './theme';
import { createInfoToggletip } from './toggletip';

export interface MenuViewCallbacks {
  onNewGame: (colorChoice: ColorChoice, difficulty: Difficulty) => void;
  onContinueGame: () => void;
  onOpenStats: () => void;
  onInstallApp: () => void;
  onThemeChanged: () => void;
}

export class MenuView {
  readonly element: HTMLElement;
  private readonly heading: HTMLHeadingElement;
  private readonly continueCard: HTMLElement;
  private readonly continueMeta: HTMLElement;
  private readonly installBtn: HTMLButtonElement;
  private readonly systemLabelSpan: HTMLSpanElement;
  private readonly themeInputs: Map<ThemePreference, HTMLInputElement> = new Map();
  private selectedColor: ColorChoice = 'white';
  private selectedDifficulty: Difficulty = 'club';

  constructor(private readonly callbacks: MenuViewCallbacks) {
    this.element = document.createElement('main');
    this.element.className = 'view view-menu';

    // Cabecera editorial
    const header = document.createElement('header');
    header.className = 'menu-header';
    this.heading = document.createElement('h1');
    this.heading.textContent = 'Ajedrez';
    this.heading.setAttribute('tabindex', '-1');
    const subtitle = document.createElement('p');
    subtitle.className = 'menu-subtitle';
    subtitle.textContent = 'Partidas locales contra Stockfish.';
    header.append(this.heading, subtitle);

    // Tarjeta de partida en curso
    this.continueCard = document.createElement('section');
    this.continueCard.className = 'continue-card';
    this.continueCard.setAttribute('aria-label', 'Partida en curso');
    this.continueCard.hidden = true;

    const continueInfo = document.createElement('div');
    continueInfo.className = 'continue-info';
    const continueTitle = document.createElement('p');
    continueTitle.className = 'continue-title';
    continueTitle.textContent = 'Partida en curso';
    this.continueMeta = document.createElement('p');
    this.continueMeta.className = 'continue-meta';
    continueInfo.append(continueTitle, this.continueMeta);

    const continueBtn = document.createElement('button');
    continueBtn.type = 'button';
    continueBtn.className = 'btn btn-primary';
    continueBtn.textContent = 'Continuar partida';
    continueBtn.addEventListener('click', () => this.callbacks.onContinueGame());

    this.continueCard.append(continueInfo, continueBtn);

    // Configuración de nueva partida
    const card = document.createElement('section');
    card.className = 'surface-card';
    card.setAttribute('aria-label', 'Nueva partida');

    const colorFieldset = this.buildSegmentedFieldset<ColorChoice>(
      'Color',
      'menu-color',
      [
        { value: 'white', label: 'Blancas' },
        { value: 'black', label: 'Negras' },
        { value: 'random', label: 'Aleatorio' },
      ],
      this.selectedColor,
      (val) => {
        this.selectedColor = val;
      },
    );

    const diffFieldset = this.buildSegmentedFieldset<Difficulty>(
      'Dificultad',
      'menu-difficulty',
      [
        { value: 'beginner', label: DIFFICULTIES.beginner.label },
        { value: 'club', label: DIFFICULTIES.club.label },
        { value: 'strong', label: DIFFICULTIES.strong.label },
      ],
      this.selectedDifficulty,
      (val) => {
        this.selectedDifficulty = val;
      },
      {
        ariaLabel: 'Qué significan las dificultades',
        text: 'Principiante juega relajado y deja oportunidades. Club ofrece partidas equilibradas. Fuerte juega con mucha precisión y casi sin descuidos.',
      },
    );

    const actions = document.createElement('div');
    actions.className = 'menu-actions';

    const newGameBtn = document.createElement('button');
    newGameBtn.type = 'button';
    newGameBtn.className = 'btn btn-primary';
    newGameBtn.textContent = 'Nueva partida';
    newGameBtn.addEventListener('click', () => {
      this.callbacks.onNewGame(this.selectedColor, this.selectedDifficulty);
    });

    const secondaryRow = document.createElement('div');
    secondaryRow.className = 'menu-secondary-row';

    const statsBtn = document.createElement('button');
    statsBtn.type = 'button';
    statsBtn.className = 'btn';
    statsBtn.textContent = 'Estadísticas';
    statsBtn.addEventListener('click', () => this.callbacks.onOpenStats());

    this.installBtn = document.createElement('button');
    this.installBtn.type = 'button';
    this.installBtn.className = 'btn';
    this.installBtn.textContent = 'Instalar app';
    this.installBtn.hidden = true;
    this.installBtn.addEventListener('click', () => this.callbacks.onInstallApp());

    secondaryRow.append(statsBtn, this.installBtn);
    actions.append(newGameBtn, secondaryRow);

    card.append(colorFieldset, diffFieldset, actions);

    // Selector de tema de 3 estados en el pie
    const footer = document.createElement('footer');
    footer.className = 'menu-footer';

    const themeFieldset = document.createElement('fieldset');
    themeFieldset.className = 'theme-fieldset';
    const themeLegend = document.createElement('legend');
    themeLegend.className = 'theme-legend';
    themeLegend.textContent = 'Apariencia';
    themeFieldset.appendChild(themeLegend);

    const themeGrid = document.createElement('div');
    themeGrid.className = 'theme-grid';

    const systemLabelResult = document.createElement('span');
    this.systemLabelSpan = systemLabelResult;

    const themeChoices: Array<{ value: ThemePreference; label: string }> = [
      { value: 'system', label: 'Sistema' },
      { value: 'light', label: 'Claro' },
      { value: 'dark', label: 'Oscuro' },
    ];

    for (const choice of themeChoices) {
      const id = `theme-${choice.value}`;
      const wrap = document.createElement('div');
      wrap.className = 'seg-option';

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'menu-theme';
      input.id = id;
      input.value = choice.value;
      input.addEventListener('change', () => {
        if (input.checked) {
          applyThemePreference(choice.value);
          this.refreshTheme();
          this.callbacks.onThemeChanged();
        }
      });

      const label = document.createElement('label');
      label.className = 'seg-label';
      label.htmlFor = id;
      if (choice.value === 'system') {
        label.appendChild(this.systemLabelSpan);
      } else {
        label.textContent = choice.label;
      }

      this.themeInputs.set(choice.value, input);
      wrap.append(input, label);
      themeGrid.appendChild(wrap);
    }

    themeFieldset.appendChild(themeGrid);
    footer.appendChild(themeFieldset);

    this.element.append(header, this.continueCard, card, footer);
    this.refreshTheme();
  }

  update(activeGame: ActiveGameSnapshot | null, installAvailable: boolean): void {
    if (activeGame) {
      const sideLabel = activeGame.playerColor === 'w' ? 'Blancas' : 'Negras';
      const diffLabel = DIFFICULTIES[activeGame.difficulty]?.label ?? activeGame.difficulty;
      const fullMoves = Math.ceil(activeGame.moves.length / 2);
      const moveText = fullMoves === 1 ? '1 jugada' : `${fullMoves} jugadas`;
      this.continueMeta.textContent = `${sideLabel} · ${diffLabel} · ${moveText}`;
      this.continueCard.hidden = false;
    } else {
      this.continueCard.hidden = true;
    }
    this.installBtn.hidden = !installAvailable;
  }

  setInstallAvailable(available: boolean): void {
    this.installBtn.hidden = !available;
  }

  refreshTheme(): void {
    const stored = getStoredThemePreference();
    const systemText = getSystemColorScheme() === 'dark' ? 'Oscuro' : 'Claro';
    this.systemLabelSpan.textContent = `Sistema (${systemText})`;

    for (const [pref, input] of this.themeInputs.entries()) {
      input.checked = pref === stored;
    }
  }

  focusHeading(): void {
    this.heading.focus({ preventScroll: true });
  }

  private buildSegmentedFieldset<T extends string>(
    legendText: string,
    groupName: string,
    choices: Array<{ value: T; label: string }>,
    initialValue: T,
    onSelect: (value: T) => void,
    info?: { ariaLabel: string; text: string },
  ): HTMLFieldSetElement {
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'option-group';

    const legend = document.createElement('legend');
    legend.className = 'option-legend';
    if (info) {
      const wrap = document.createElement('span');
      wrap.className = 'inline-info-label';
      wrap.append(document.createTextNode(legendText), createInfoToggletip(info));
      legend.appendChild(wrap);
    } else {
      legend.textContent = legendText;
    }
    fieldset.appendChild(legend);

    const grid = document.createElement('div');
    grid.className = 'segmented-grid';

    for (const choice of choices) {
      const id = `${groupName}-${choice.value}`;
      const wrap = document.createElement('div');
      wrap.className = 'seg-option';

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = groupName;
      input.id = id;
      input.value = choice.value;
      input.checked = choice.value === initialValue;
      input.addEventListener('change', () => {
        if (input.checked) {
          onSelect(choice.value);
        }
      });

      const label = document.createElement('label');
      label.className = 'seg-label';
      label.htmlFor = id;
      label.textContent = choice.label;

      wrap.append(input, label);
      grid.appendChild(wrap);
    }

    fieldset.appendChild(grid);
    return fieldset;
  }
}
