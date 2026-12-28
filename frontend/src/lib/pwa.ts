/** Milliseconds to wait for a quiet moment before applying an update. */
export const UPDATE_IDLE_DELAY_MS = 4000;

/**
 * True while something needs the page left alone: a dialog is open, or an
 * input, textarea or select is focused (the designer is mid-measurement).
 * A downloaded update waits instead of interrupting.
 */
export function isBusyForUpdate(doc: Document | undefined = globalThis.document): boolean {
  if (!doc) return false;
  if (doc.querySelector('dialog[open]')) return true;
  const active = doc.activeElement;
  if (!active || active === doc.body) return false;
  const tag = active.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * Ask the browser to keep this app's data stored durably so that iOS/Chrome
 * do not evict IndexedDB under storage pressure. Browsers may decline or
 * ignore the request; the app still works when they do.
 *  - Chrome/Android grants it once the app is used; Firefox prompts.
 *  - Installed home screen apps are already treated as persistent.
 *  - Returns null when the Storage API is unavailable.
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) return null;
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) return true;
    }
    if (typeof navigator.storage.persist !== 'function') return null;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

/** Whether this device has granted persistent storage (null = cannot tell). */
export async function isStoragePersisted(): Promise<boolean | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) return null;
    if (typeof navigator.storage.persisted !== 'function') return null;
    return await navigator.storage.persisted();
  } catch {
    return null;
  }
}
