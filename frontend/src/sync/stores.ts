import { useSyncExternalStore } from 'react';

interface BooleanStore {
  subscribe: (listener: () => void) => () => void;
  get: () => boolean;
  set: (value: boolean) => void;
}

function createBooleanStore(initial: boolean): BooleanStore {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => value,
    set(next) {
      if (next === value) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
  };
}

const onlineStore = createBooleanStore(
  typeof navigator === 'undefined' ? true : navigator.onLine,
);
const syncingStore = createBooleanStore(false);

/** navigator.onLine as a reactive boolean (kept up to date by the triggers). */
export function useOnline(): boolean {
  return useSyncExternalStore(onlineStore.subscribe, onlineStore.get, onlineStore.get);
}

export function isOnlineNow(): boolean {
  return onlineStore.get();
}

export function setOnline(value: boolean): void {
  onlineStore.set(value);
}

/** True while a sync cycle is running, for disabling buttons and labels. */
export function useIsSyncing(): boolean {
  return useSyncExternalStore(syncingStore.subscribe, syncingStore.get, syncingStore.get);
}

export function setSyncing(value: boolean): void {
  syncingStore.set(value);
}
