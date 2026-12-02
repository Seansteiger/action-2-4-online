import { useEffect, useState } from 'react';

interface FullscreenDocument extends Document {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface ScreenOrientationWithLock extends ScreenOrientation {
  lock?: (orientation: 'landscape' | 'portrait' | 'any') => Promise<void>;
}

function isTouchOrCoarseDevice(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  return coarse || hasTouch;
}

export function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const doc = document as FullscreenDocument;
  const root = document.documentElement as FullscreenElement | null;
  if (!root) {
    return false;
  }
  const enabled = Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
  const hasRequest =
    typeof root.requestFullscreen === 'function' ||
    typeof root.webkitRequestFullscreen === 'function';
  return enabled && hasRequest;
}

export function isFullscreenActive(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

async function lockLandscapeIfMobile(): Promise<void> {
  if (typeof window === 'undefined' || !isTouchOrCoarseDevice()) {
    return;
  }
  try {
    const orientation = window.screen?.orientation as ScreenOrientationWithLock | undefined;
    if (orientation && typeof orientation.lock === 'function') {
      await orientation.lock('landscape');
    }
  } catch {
    // Ignore on unsupported browsers (e.g., iOS Safari or desktop)
  }
}

async function requestRootFullscreen(): Promise<void> {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement as FullscreenElement | null;
  if (!root) {
    return;
  }
  try {
    if (typeof root.requestFullscreen === 'function') {
      await root.requestFullscreen();
    } else if (typeof root.webkitRequestFullscreen === 'function') {
      await root.webkitRequestFullscreen();
    }
  } catch {
    // Ignore user-cancelled or disallowed fullscreen transitions
  }
}

export async function enterLandscapeFullscreen(): Promise<void> {
  if (!isFullscreenActive() && isFullscreenSupported()) {
    await requestRootFullscreen();
  }
  await lockLandscapeIfMobile();
}

export async function toggleFullscreen(): Promise<void> {
  if (typeof document === 'undefined') {
    return;
  }
  if (isFullscreenActive()) {
    const doc = document as FullscreenDocument;
    try {
      if (typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen();
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // Ignore fullscreen exit errors
    }
    return;
  }

  if (isFullscreenSupported()) {
    await requestRootFullscreen();
    await lockLandscapeIfMobile();
  }
}

export function useIsFullscreen(): boolean {
  const [active, setActive] = useState<boolean>(isFullscreenActive);

  useEffect(() => {
    const update = () => {
      setActive(isFullscreenActive());
    };
    update();
    document.addEventListener('fullscreenchange', update);
    document.addEventListener('webkitfullscreenchange', update);
    return () => {
      document.removeEventListener('fullscreenchange', update);
      document.removeEventListener('webkitfullscreenchange', update);
    };
  }, []);

  return active;
}

function checkIsPortraitMobile(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const portrait = window.innerHeight > window.innerWidth;
  if (!portrait) {
    return false;
  }
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const narrow = Math.min(window.innerWidth, window.innerHeight) <= 640;
  return coarse || narrow;
}

export function useIsPortraitMobile(): boolean {
  const [isPortraitMobile, setIsPortraitMobile] = useState<boolean>(checkIsPortraitMobile);

  useEffect(() => {
    const update = () => {
      setIsPortraitMobile(checkIsPortraitMobile());
    };

    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', update);

    const mediaQuery = window.matchMedia?.('(pointer: coarse)');
    if (mediaQuery) {
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', update);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(update);
      }
    }

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      vv?.removeEventListener('resize', update);
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === 'function') {
          mediaQuery.removeEventListener('change', update);
        } else if (typeof mediaQuery.removeListener === 'function') {
          mediaQuery.removeListener(update);
        }
      }
    };
  }, []);

  return isPortraitMobile;
}
