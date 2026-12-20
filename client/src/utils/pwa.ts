import { useSyncExternalStore } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export interface PwaState {
  isStandalone: boolean;
  canInstall: boolean;
  isIosSafari: boolean;
  updateReady: boolean;
}

export interface PwaHandle extends PwaState {
  promptInstall: () => Promise<void>;
  applyUpdate: () => void;
}

const STANDALONE_QUERIES = [
  '(display-mode: standalone)',
  '(display-mode: fullscreen)',
  '(display-mode: minimal-ui)',
] as const;

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  return STANDALONE_QUERIES.some((query) => window.matchMedia(query).matches);
}

function detectIosSafari(isStandalone: boolean): boolean {
  if (typeof window === 'undefined' || isStandalone) return false;
  const ua = window.navigator.userAgent;
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  if (!isIosDevice) return false;
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !isOtherIosBrowser;
  return isSafari;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let awaitingReload = false;

let currentState: PwaState = (() => {
  const isStandalone = detectStandalone();
  return {
    isStandalone,
    canInstall: false,
    isIosSafari: detectIosSafari(isStandalone),
    updateReady: false,
  };
})();

const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function updateState(patch: Partial<PwaState>): void {
  const next: PwaState = { ...currentState, ...patch };
  if (
    next.isStandalone === currentState.isStandalone &&
    next.canInstall === currentState.canInstall &&
    next.isIosSafari === currentState.isIosSafari &&
    next.updateReady === currentState.updateReady
  ) {
    return;
  }
  currentState = next;
  emitChange();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): PwaState {
  return currentState;
}

let initialized = false;

function initPwa(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const syncStandalone = () => {
    const isStandalone = detectStandalone();
    document.documentElement.dataset.standalone = isStandalone ? 'true' : 'false';
    if (isStandalone) {
      deferredPrompt = null;
    }
    updateState({
      isStandalone,
      canInstall: !isStandalone && deferredPrompt !== null,
      isIosSafari: detectIosSafari(isStandalone),
    });
  };

  for (const query of STANDALONE_QUERIES) {
    const mq = window.matchMedia(query);
    mq.addEventListener?.('change', syncStandalone);
  }

  window.addEventListener('beforeinstallprompt', (event: Event) => {
    if (detectStandalone()) {
      return;
    }
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    updateState({ canInstall: true });
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    updateState({ canInstall: false });
  });

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    const registerSw = async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        swRegistration = reg;

        if (reg.waiting && navigator.serviceWorker.controller) {
          updateState({ updateReady: true });
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (
              installing.state === 'installed' &&
              navigator.serviceWorker.controller
            ) {
              updateState({ updateReady: true });
            }
          });
        });
      } catch {
        // Ignore registration failures (e.g., restricted context)
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!awaitingReload) return;
      awaitingReload = false;
      window.location.reload();
    });

    if (document.readyState === 'complete') {
      void registerSw();
    } else {
      window.addEventListener('load', () => void registerSw(), { once: true });
    }
  }
}

initPwa();

async function promptInstall(): Promise<void> {
  if (!deferredPrompt || currentState.isStandalone) return;
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  updateState({ canInstall: false });
  try {
    await promptEvent.prompt();
    await promptEvent.userChoice;
  } catch {
    // Ignore aborted or cancelled prompt errors
  }
}

function applyUpdate(): void {
  const waiting = swRegistration?.waiting;
  if (!waiting) {
    updateState({ updateReady: false });
    return;
  }
  awaitingReload = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

export function usePwa(): PwaHandle {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    ...state,
    promptInstall,
    applyUpdate,
  };
}

export function installPwaNativeGuards(): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }

  const onContextMenu = (event: MouseEvent) => {
    if (document.documentElement.dataset.standalone !== 'true') return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable="true"], .selectable')) {
      return;
    }
    event.preventDefault();
  };

  const onGestureStart = (event: Event) => {
    if (document.documentElement.dataset.standalone !== 'true') return;
    const target = event.target;
    if (target instanceof Element && target.closest('.allow-zoom')) {
      return;
    }
    event.preventDefault();
  };

  document.addEventListener('contextmenu', onContextMenu);
  document.addEventListener('gesturestart', onGestureStart);

  return () => {
    document.removeEventListener('contextmenu', onContextMenu);
    document.removeEventListener('gesturestart', onGestureStart);
  };
}
