import { registerSW } from 'virtual:pwa-register';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface PwaController {
  canInstall: () => boolean;
  promptInstall: () => Promise<boolean>;
  onInstallAvailable: (listener: (available: boolean) => void) => () => void;
}

export function registerPwa(): PwaController {
  registerSW({
    immediate: true,
    onOfflineReady() {
      // SW listo para uso offline
    },
  });

  let deferredPrompt: BeforeInstallPromptEvent | null = null;
  const listeners = new Set<(available: boolean) => void>();

  const notify = (available: boolean) => {
    for (const listener of listeners) {
      listener(available);
    }
  };

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify(true);
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notify(false);
  });

  return {
    canInstall: () => deferredPrompt !== null,
    promptInstall: async () => {
      if (!deferredPrompt) return false;
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      notify(false);
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      return choice.outcome === 'accepted';
    },
    onInstallAvailable: (listener) => {
      listeners.add(listener);
      listener(deferredPrompt !== null);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
