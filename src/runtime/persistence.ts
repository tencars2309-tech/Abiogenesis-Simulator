// Wallpaper save storage (WP-12).
//
// Primary store: IndexedDB database "abiogenesis-wallpaper" with one "current"
// slot and one "backup" slot (every save rotates current -> backup). When
// IndexedDB is unavailable or throws, the same two slots live in localStorage.
// On pagehide the caller also writes a synchronous localStorage copy (IndexedDB
// writes are async and may not finish while the page is being torn down); the
// loader picks the newest copy by `savedAt`.
//
// Saves are opaque JSON strings in the lab format (`CreateSaveJson` in
// src/abiogenesis/save.ts), so this module never parses world state.
import { LATEST_SAVE_KEY } from "../abiogenesis/save";

const DB_NAME = "abiogenesis-wallpaper";
const DB_VERSION = 1;
const STORE_NAME = "saves";
const OPEN_TIMEOUT_MS = 4000;

const LS_PREFIX = "abiogenesis.wallpaper";
const LS_KEYS = {
  current: `${LS_PREFIX}.current.json`,
  backup: `${LS_PREFIX}.backup.json`
} as const;
const LS_META_KEY = `${LS_PREFIX}.meta.json`;

/** Largest save (in UTF-16 chars) written synchronously to localStorage on pagehide. */
export const SYNC_FALLBACK_MAX_CHARS = 2_000_000;

export type SaveSlot = "current" | "backup";
export type SaveMedium = "indexedDB" | "localStorage" | "legacy";

export type SaveCandidate = {
  slot: SaveSlot;
  medium: SaveMedium;
  json: string;
  savedAt: number;
};

export type PersistResult = {
  ok: boolean;
  medium: SaveMedium | null;
  bytes: number;
  error?: unknown;
};

type SaveRecord = {
  json: string;
  savedAt: number;
  reason: string;
};

type LocalMeta = Partial<Record<SaveSlot, { savedAt: number; bytes: number }>>;

export class WallpaperPersistence {
  private constructor(private db: IDBDatabase | null) {}

  /** Opens IndexedDB, falling back to localStorage-only when that fails. Never throws. */
  static async open(): Promise<WallpaperPersistence> {
    const db = await openDatabase().catch((error) => {
      console.warn("[Abiogenesis persistence] IndexedDB unavailable; using localStorage.", error);
      return null;
    });
    requestPersistentStorage();
    return new WallpaperPersistence(db);
  }

  get backend(): "indexedDB" | "localStorage" {
    return this.db ? "indexedDB" : "localStorage";
  }

  /**
   * Every stored save, newest first. Try them in order until one loads. When the
   * wallpaper store is empty, the lab's latest localStorage save is offered once
   * as a `legacy` candidate; after it is saved here the store is no longer empty.
   */
  async loadCandidates(): Promise<SaveCandidate[]> {
    const candidates: SaveCandidate[] = [];
    if (this.db) {
      for (const slot of ["current", "backup"] as const) {
        const record = await this.readRecord(slot);
        if (record) candidates.push({ slot, medium: "indexedDB", json: record.json, savedAt: record.savedAt });
      }
    }
    const meta = readLocalMeta();
    for (const slot of ["current", "backup"] as const) {
      const json = readLocal(LS_KEYS[slot]);
      if (json) candidates.push({ slot, medium: "localStorage", json, savedAt: meta[slot]?.savedAt ?? 0 });
    }
    candidates.sort((a, b) => b.savedAt - a.savedAt);

    if (candidates.length === 0) {
      const legacy = readLocal(LATEST_SAVE_KEY);
      if (legacy) candidates.push({ slot: "current", medium: "legacy", json: legacy, savedAt: 0 });
      // WP-60: a world baked into the page at build time (pack-lively --seed-save)
      // starts the first run when nothing else is stored, e.g. the owner's lab world.
      const seeded = readEmbeddedSeedSave();
      if (seeded) candidates.push({ slot: "current", medium: "legacy", json: seeded, savedAt: 0 });
    }
    return candidates;
  }

  /** Rotates current -> backup and writes `json` as current. Falls back to localStorage. */
  async save(json: string, reason: string): Promise<PersistResult> {
    const record: SaveRecord = { json, savedAt: Date.now(), reason };
    if (this.db) {
      try {
        await this.writeRecord(record);
        return { ok: true, medium: "indexedDB", bytes: json.length };
      } catch (error) {
        console.warn("[Abiogenesis persistence] IndexedDB save failed; trying localStorage.", error);
      }
    }
    return this.saveLocal(record, true);
  }

  /**
   * Synchronous best-effort copy for pagehide/unload. Skips saves over
   * SYNC_FALLBACK_MAX_CHARS when IndexedDB is the primary store, to stay well
   * inside the localStorage quota.
   */
  saveSync(json: string, reason: string): PersistResult {
    if (this.db && json.length > SYNC_FALLBACK_MAX_CHARS) {
      return { ok: false, medium: null, bytes: json.length, error: new Error("Save too large for sync fallback.") };
    }
    // When IndexedDB is primary, keep only one localStorage copy (no rotation) to save quota.
    return this.saveLocal({ json, savedAt: Date.now(), reason }, !this.db);
  }

  private saveLocal(record: SaveRecord, rotate: boolean): PersistResult {
    const meta = readLocalMeta();
    try {
      if (rotate) {
        const previous = readLocal(LS_KEYS.current);
        if (previous) {
          try {
            window.localStorage.setItem(LS_KEYS.backup, previous);
            meta.backup = meta.current ?? { savedAt: 0, bytes: previous.length };
          } catch {
            // No room for a backup; the current slot matters more.
            removeLocal(LS_KEYS.backup);
            delete meta.backup;
          }
        }
      }
      try {
        window.localStorage.setItem(LS_KEYS.current, record.json);
      } catch {
        // Quota: drop the backup and retry once.
        removeLocal(LS_KEYS.backup);
        delete meta.backup;
        window.localStorage.setItem(LS_KEYS.current, record.json);
      }
      meta.current = { savedAt: record.savedAt, bytes: record.json.length };
      window.localStorage.setItem(LS_META_KEY, JSON.stringify(meta));
      return { ok: true, medium: "localStorage", bytes: record.json.length };
    } catch (error) {
      console.warn("[Abiogenesis persistence] localStorage save failed.", error);
      return { ok: false, medium: null, bytes: record.json.length, error };
    }
  }

  private readRecord(slot: SaveSlot): Promise<SaveRecord | null> {
    const db = this.db;
    if (!db) return Promise.resolve(null);
    return new Promise<SaveRecord | null>((resolve) => {
      try {
        const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(slot);
        request.onsuccess = () => resolve(isSaveRecord(request.result) ? request.result : null);
        request.onerror = () => {
          console.warn(`[Abiogenesis persistence] Could not read ${slot} slot.`, request.error);
          resolve(null);
        };
      } catch (error) {
        console.warn(`[Abiogenesis persistence] Could not read ${slot} slot.`, error);
        resolve(null);
      }
    });
  }

  private writeRecord(record: SaveRecord): Promise<void> {
    const db = this.db;
    if (!db) return Promise.reject(new Error("IndexedDB is not open."));
    return new Promise<void>((resolve, reject) => {
      try {
        const transaction = db.transaction(STORE_NAME, "readwrite");
        const store = transaction.objectStore(STORE_NAME);
        const previous = store.get("current");
        previous.onsuccess = () => {
          if (isSaveRecord(previous.result)) store.put(previous.result, "backup");
          store.put(record, "current");
        };
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB save aborted."));
      } catch (error) {
        reject(error);
      }
    });
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    const finish = (error: unknown, db?: IDBDatabase): void => {
      if (settled) {
        db?.close();
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      if (db) resolve(db);
      else reject(error);
    };
    const timer = window.setTimeout(() => finish(new Error("IndexedDB open timed out.")), OPEN_TIMEOUT_MS);
    try {
      if (typeof indexedDB === "undefined" || !indexedDB) throw new Error("indexedDB is not defined.");
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
      };
      request.onsuccess = () => {
        const db = request.result;
        // Another tab upgrading the schema: let it, and fall back to localStorage here.
        db.onversionchange = () => db.close();
        finish(null, db);
      };
      request.onerror = () => finish(request.error ?? new Error("IndexedDB open failed."));
      request.onblocked = () => finish(new Error("IndexedDB open blocked."));
    } catch (error) {
      finish(error);
    }
  });
}

function requestPersistentStorage(): void {
  try {
    navigator.storage
      ?.persist?.()
      .then((granted) => console.info(`[Abiogenesis persistence] Persistent storage ${granted ? "granted" : "not granted"}.`))
      .catch(() => undefined);
  } catch {
    // Best effort only.
  }
}

function isSaveRecord(value: unknown): value is SaveRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<SaveRecord>;
  return typeof record.json === "string" && record.json.length > 0 && Number.isFinite(record.savedAt);
}

function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function removeLocal(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore.
  }
}

function readLocalMeta(): LocalMeta {
  try {
    const parsed = JSON.parse(readLocal(LS_META_KEY) ?? "{}") as unknown;
    return parsed && typeof parsed === "object" ? (parsed as LocalMeta) : {};
  } catch {
    return {};
  }
}

/** WP-60: save JSON embedded by `build-wallpaper --seed-save` in <script id="abiogenesis-seed-save">. */
function readEmbeddedSeedSave(): string | null {
  try {
    const element = typeof document !== "undefined" ? document.getElementById("abiogenesis-seed-save") : null;
    const text = element?.textContent?.trim();
    return text ? text : null;
  } catch {
    return null;
  }
}