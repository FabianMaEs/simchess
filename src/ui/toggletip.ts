let initialized = false;
let tipCounter = 0;

function nextTipId(): string {
  tipCounter += 1;
  return `info-tip-${tipCounter}`;
}

export interface InfoToggletipOptions {
  id?: string;
  ariaLabel: string;
  text: string;
}

/**
 * Inicializa polyfills condicionales por feature-detection y mantiene
 * sincronizado `aria-expanded` en todos los botones toggletip.
 */
export function initToggletips(): void {
  if (initialized || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    void import('@oddbird/popover-polyfill');
  }

  if (
    typeof HTMLButtonElement !== 'undefined' &&
    !('interestForElement' in HTMLButtonElement.prototype)
  ) {
    void import('interestfor');
  }

  // Fallback para navegadores sin soporte nativo de popover="hint"
  document.addEventListener(
    'beforetoggle',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.classList.contains('info-popover')) return;
      const toggleEv = event as Event & { newState?: string };
      if (toggleEv.newState !== 'open') return;
      const attr = target.getAttribute('popover');
      const prop = (target as HTMLElement & { popover?: string }).popover;
      if (attr === 'hint' && prop !== 'hint') {
        target.setAttribute('popover', 'auto');
      }
    },
    true,
  );

  // Sincronización de aria-expanded para lectores de pantalla
  document.addEventListener(
    'toggle',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.classList.contains('info-popover') || !target.id) return;
      const toggleEv = event as Event & { newState?: string };
      const isOpen = toggleEv.newState === 'open';
      const trigger = document.querySelector<HTMLButtonElement>(
        `button[popovertarget="${target.id}"]`,
      );
      if (trigger) {
        trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      }
    },
    true,
  );
}

/**
 * Crea un botón `i` accesible acompañado de su tooltip/popover explicativo.
 */
export function createInfoToggletip(options: InfoToggletipOptions): DocumentFragment {
  const id = options.id ?? nextTipId();
  const fragment = document.createDocumentFragment();

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'info-btn';
  btn.setAttribute('interestfor', id);
  btn.setAttribute('popovertarget', id);
  btn.setAttribute('popovertargetaction', 'show');
  btn.setAttribute('aria-label', options.ariaLabel);
  btn.setAttribute('aria-expanded', 'false');
  btn.textContent = 'i';

  const tip = document.createElement('div');
  tip.id = id;
  tip.setAttribute('popover', 'hint');
  tip.setAttribute('role', 'tooltip');
  tip.className = 'info-popover';
  tip.textContent = options.text;

  fragment.append(btn, tip);
  return fragment;
}
