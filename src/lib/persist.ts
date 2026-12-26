import { backup } from "./recovery";
import { wholeMinuteTimes } from "./travelTime";
import type { Proposal } from "./proposal";
import { browserAccess } from "./sharing";

import { encodeStoredState, encodeStoredJson, decodeStoredState } from "./storageCodec";

const KEY = "transplan-krakow-v1";

type PersistShape = Proposal;

function storageKey(): string {
  const id = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("network");
  const mode = browserAccess()?.writeToken ? "write" : "read";
  return id === null ? KEY : `${KEY}:network:${id.toLowerCase()}:${mode}`;
}

export function loadState(): PersistShape | null {
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return null;
    const data = decodeStoredState(raw) as PersistShape;
    return { ...data, lines: wholeMinuteTimes(data.lines ?? []) };
  } catch {
    return null;
  }
}

function writeStored(key: string, stored: string, strict: boolean) {
  try {
    try { localStorage.setItem(key, stored); }
    catch {
      // Old uncompressed map caches may fill the origin quota. Compact only
      // regenerable base data, preserving every saved user project and backup.
      for (const cacheKey of ["transplan-base-cache-v6", "transplan-osm-cache-v5", "transplan-osm-cache-v4", "transplan-osm-cache-v3"]) {
        const cache = localStorage.getItem(cacheKey);
        if (cache && !cache.startsWith("transplan-lz:")) localStorage.setItem(cacheKey, encodeStoredState(JSON.parse(cache)));
      }
      localStorage.setItem(key, stored);
    }
    if (key === KEY) backup(key, stored, true);
  } catch (error) {
    if (!strict && key === KEY) backup(key, stored, false);
    if (strict) throw new Error(error instanceof Error && error.name !== "QuotaExceededError" ? `Nie udało się zapisać projektu: ${error.message}`
      : "Brak miejsca na zapis projektu w przeglądarce. Wyeksportuj projekt i zwolnij miejsce przed importem.");
  }
}
const encode = (raw: string) => raw.length > 1000000 ? encodeStoredJson(raw) : raw;

// Every save gets a version; an older background result never overwrites a newer save.
let version = 0, saved = 0, running = false;
let pending: { key: string; data: PersistShape; version: number } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let worker: Worker | null | undefined;

/** Synchronous save (imports, unload). Supersedes any scheduled background save. */
export function saveState(data: PersistShape, strict = false): void {
  const current = ++version;
  pending = null; clearTimeout(timer); timer = undefined;
  writeStored(storageKey(), encode(JSON.stringify(data)), strict);
  saved = current;
}

function backgroundWorker() {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL("./persist.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ version: number; key: string; stored: string }>) => {
      running = false;
      if (data.version > saved) { writeStored(data.key, data.stored, false); saved = data.version; }
      if (pending && pending.version <= saved) pending = null;
      if (pending) defer();
    };
    worker.onerror = () => { worker?.terminate(); worker = null; running = false; if (pending) defer(); };
  } catch { worker = null; }
  return worker;
}
function defer() {
  if (timer === undefined) timer = setTimeout(() => { timer = undefined; flushInBackground(); }, 300);
}
function flushInBackground() {
  if (!pending || running) return;
  const { key, data, version: current } = pending, raw = JSON.stringify(data), background = raw.length > 1000000 ? backgroundWorker() : null;
  if (!background) { pending = null; writeStored(key, encode(raw), false); saved = Math.max(saved, current); return; }
  running = true;
  background.postMessage({ version: current, key, raw });
}

/** Coalesced save for edits: large projects are compressed in a worker, so
 * dragging a takt or moving a stop never waits ~1 s for LZ compression. */
export function scheduleSaveState(data: PersistShape): void {
  if (typeof window === "undefined" || typeof Worker === "undefined") return saveState(data);
  pending = { key: storageKey(), data, version: ++version };
  defer();
}

/** Write a scheduled save now (the tab is being hidden or closed). */
export function flushSaveState(): void {
  if (!pending) return;
  const { key, data, version: current } = pending;
  pending = null; clearTimeout(timer); timer = undefined;
  writeStored(key, encode(JSON.stringify(data)), false);
  saved = Math.max(saved, current);
}
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushSaveState);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSaveState(); });
}

export function exportProposal(data: PersistShape): void {
  const blob = new Blob([JSON.stringify(data)], {
    type: "application/json",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `transplan-krakow-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}
