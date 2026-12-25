// Local-first storage: the workspace autosaves to IndexedDB, no account needed.

const DB = "valence";
const KV = "kv";
const LIB = "library";

export interface Title {
  note?: string;
  name: string;
  formula: string;
  /** R/S and E/Z labels once the molecule has settled. */
  stereo?: string;
}

export interface SavedWorkspace {
  flat: boolean;
  /** SMILES for a 2D sketch, MOL text (with coordinates) for a 3D model. */
  data: string;
  savedAt: number;
  title?: Title;
}

export interface CustomElement {
  symbol: string;
  name: string;
  mass: number;
  en: number;
  valence: number;
  lonePairs: number;
  rcov: number;
  rvdw: number;
  color: number;
  metal: boolean;
}

export interface LibraryItem {
  id?: number;
  name: string;
  formula: string;
  flat: boolean;
  data: string;
  savedAt: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV);
      if (!db.objectStoreNames.contains(LIB)) db.createObjectStore(LIB, { keyPath: "id", autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(store, mode).objectStore(store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

// Private windows and blocked site data make IndexedDB throw: the app must work without it.
async function safe<T>(p: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await p();
  } catch {
    return fallback;
  }
}

export const saveWorkspace = (w: SavedWorkspace) => safe(() => run(KV, "readwrite", (s) => s.put(w, "workspace")).then(() => true), false);
export const loadWorkspace = () => safe(() => run<SavedWorkspace | undefined>(KV, "readonly", (s) => s.get("workspace")), undefined);
export const saveCustomElements = (list: CustomElement[]) => safe(() => run(KV, "readwrite", (s) => s.put(list, "elements")).then(() => true), false);
export const loadCustomElements = () => safe(() => run<CustomElement[] | undefined>(KV, "readonly", (s) => s.get("elements")).then((v) => v ?? []), []);
export const listLibrary = () => safe(() => run<LibraryItem[]>(LIB, "readonly", (s) => s.getAll()), []);
export const addToLibrary = (item: LibraryItem) => safe(() => run(LIB, "readwrite", (s) => s.add(item)).then(() => true), false);
export const removeFromLibrary = (id: number) => safe(() => run(LIB, "readwrite", (s) => s.delete(id)).then(() => true), false);

/** One step of a lesson: a molecule exactly as it was, how it was drawn, and an optional caption. */
export interface Slide {
  id: string;
  name: string;
  formula: string;
  /** Lossless workspace text (Engine.export_state). */
  state: string;
  flat: boolean;
  view: string;
  title: Title | null;
  caption: string;
}

export const saveDeck = (slides: Slide[]) => safe(() => run(KV, "readwrite", (s) => s.put(slides, "deck")).then(() => true), false);
export const loadDeck = () => safe(() => run<Slide[] | undefined>(KV, "readonly", (s) => s.get("deck")).then((v) => (Array.isArray(v) ? v : [])), [] as Slide[]);
