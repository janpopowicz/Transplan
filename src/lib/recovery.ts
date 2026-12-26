import { create } from "zustand";
import { decodeStoredState } from "./storageCodec";
import { parseProposal } from "./proposal";

interface Draft { key: string; updated: number; stored: string; synced?: boolean }
const session = Date.now().toString(36);
let cleaned = false;
async function pruneSynced() {
  const db = await open();
  const tx = db.transaction("drafts", "readwrite");
  const cursor = tx.objectStore("drafts").openCursor();
  const cutoff = Date.now() - 7 * 86400000;
  cursor.onsuccess = () => {
    const row = cursor.result;
    if (!row) return;
    if (row.value.synced && row.value.updated < cutoff) row.delete();
    row.continue();
  };
}
export const useRecovery = create(() => ({ warning: "", saved: 0 }));
let database: Promise<IDBDatabase> | undefined;
function open() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("transplan-recovery", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts", { keyPath: "key" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Baza kopii jest zablokowana"));
  }).catch((error) => { database = undefined; throw error; });
}
async function run<T>(operation: (store: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode = "readonly") {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction("drafts", mode);
    const request = operation(tx.objectStore("drafts"));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
export async function drafts(): Promise<Draft[]> {
  return (await run<Draft[]>((store) => store.getAll())).sort((a, b) => b.updated - a.updated);
}
export function removeDraft(key: string) { return run((store) => store.delete(key), "readwrite"); }
export function draftProposal(draft: Draft) {
  const value = decodeStoredState(draft.stored) as { local?: unknown };
  return parseProposal(value.local ?? value);
}
export async function readDraft(key: string): Promise<string | undefined> {
  const draft = await run<Draft | undefined>((store) => store.get(key));
  return draft?.stored;
}
export function backup(key: string, stored: string, localSaved: boolean, synced = false) {
  if (typeof window === "undefined") return;
  if (!cleaned) {
    cleaned = true;
    void pruneSynced().catch(() => {});
  }
  const shared = key.startsWith("transplan-sync:");
  // A later reload must not overwrite an emergency local draft with an older project.
  if (!shared && !localSaved) key += ":emergency:" + session;
  const updated = Date.now();
  const warning = "Brak miejsca na zapis. Pobierz projekt przez Plik → Eksportuj.";
  if (!localSaved) useRecovery.setState({ warning: "Trwa zapis awaryjny w IndexedDB…" });
  void run((store) => store.put({ key, stored, updated, synced }), "readwrite").then(() => {
    // After commit, release the synchronous fallback only if it still belongs to this write.
    if (shared) {
      try {
        if (localStorage.getItem(key) === stored) localStorage.removeItem(key);
      } catch { /* The IndexedDB copy is durable. */ }
    }
    useRecovery.setState({ saved: updated, warning: localSaved ? "" :
      "Kopia tylko w IndexedDB. Przed dalszą edycją po odświeżeniu sprawdź Plik → Odzyskaj szkic." });
  }, () => useRecovery.setState({ warning: localSaved ? "Zapis lokalny działa bez dodatkowej kopii IndexedDB." : warning }));
}
