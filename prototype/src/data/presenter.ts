import { useSyncExternalStore } from 'react';

// Presenter tools (sample documents, "alter a record", reset) are hidden by default so the screens look
// exactly like the product. The presenter switches them on with Ctrl + Shift + D (or by adding ?presenter to the address).

const KEY = 'ddvs-prototype-presenter';
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    if (new URLSearchParams(window.location.search).has('presenter')) sessionStorage.setItem(KEY, '1');
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

let on = read();

export function togglePresenterMode() {
  on = !on;
  try { sessionStorage.setItem(KEY, on ? '1' : '0'); } catch { /* ignore */ }
  listeners.forEach(listener => listener());
}

export function usePresenterMode(): boolean {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => on,
  );
}
