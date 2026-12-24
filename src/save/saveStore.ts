export const SAVE_SCHEMA_VERSION = 1;
const STORAGE_KEY = 'portship_save_v1';

export interface SaveStore<T> {
  save(state: T): void;
  load(): T | null;
  clear(): void;
  hasSave(): boolean;
  exportJson(state: T): string;
  importJson(raw: string): T | null;
}

export class LocalSaveStore<T extends { version: number }> implements SaveStore<T> {
  private readonly key: string;

  constructor(key = STORAGE_KEY) {
    this.key = key;
  }

  save(state: T): void {
    try {
      const payload = JSON.stringify({ ...state, version: SAVE_SCHEMA_VERSION });
      localStorage.setItem(this.key, payload);
    } catch (err) {
      console.warn('Save failed:', err);
    }
  }

  load(): T | null {
    try {
      const raw = localStorage.getItem(this.key);
      if (!raw) return null;
      return this.importJson(raw);
    } catch {
      return null;
    }
  }

  clear(): void {
    try {
      localStorage.removeItem(this.key);
    } catch {
      // ignore storage errors
    }
  }

  hasSave(): boolean {
    try {
      return localStorage.getItem(this.key) !== null;
    } catch {
      return false;
    }
  }

  exportJson(state: T): string {
    return JSON.stringify({ ...state, version: SAVE_SCHEMA_VERSION }, null, 2);
  }

  importJson(raw: string): T | null {
    try {
      const parsed = JSON.parse(raw) as T;
      if (!parsed || typeof parsed !== 'object') return null;
      if (typeof parsed.version !== 'number') return null;
      return parsed;
    } catch {
      return null;
    }
  }
}
