// SPDX-License-Identifier: GPL-3.0-or-later
const key = 'cnf-launcher.browser-preview.v1';

export function createPreviewStore<T>(initial: T, restore: (saved: T) => T) {
  let memory = initial;
  let memoryOnly = false;

  function read(): T {
    if (memoryOnly) {
      return structuredClone(memory);
    }
    try {
      const saved = localStorage.getItem(key);
      return saved ? restore(JSON.parse(saved) as T) : structuredClone(initial);
    } catch {
      return structuredClone(memory);
    }
  }

  function locked<R>(action: () => R) {
    if (memoryOnly || !navigator.locks) {
      return Promise.resolve().then(action);
    }
    let started = false;
    return navigator.locks
      .request(key, () => {
        started = true;
        return action();
      })
      .catch((error: unknown) => {
        if (!started && error instanceof DOMException && error.name === 'SecurityError') {
          memoryOnly = true;
          return action();
        }
        throw error;
      });
  }

  function update<R>(change: (draft: T) => R) {
    return locked(() => {
      const draft = read();
      const result = change(draft);
      memory = draft;
      if (!memoryOnly) {
        try {
          localStorage.setItem(key, JSON.stringify(draft));
        } catch {
          memoryOnly = true;
        }
      }
      return result;
    });
  }

  function reset() {
    return locked(() => {
      memory = initial;
      if (!memoryOnly) {
        try {
          localStorage.removeItem(key);
        } catch {
          memoryOnly = true;
        }
      }
    });
  }

  return { read, update, reset };
}
