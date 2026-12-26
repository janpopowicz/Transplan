import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, stat, writeFile, readdir, rm } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { resolve, join } from "node:path";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import { OSM_QUERIES } from "../src/lib/osmQueries.ts";
import { badRequest, exactObject, limitedBytes, queryParams, rateLimit, readJson, safeHandler } from "./security.mjs";

const compress = promisify(gzip);
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const MAX_RETRY = 24 * 60 * 60 * 1000;
/** Extra time after the Overpass query timeout for transferring the body. */
const TRANSFER_SECONDS = 120;
/** Official instance first, then independent mirrors. Each one gets its own deadline. */
export const OVERPASS_ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const MiB = 1024 * 1024;
/** Validation budgets with roughly 2x headroom over the full BBOX measured on
 * 2026-11-05: roads 86.5 MB / 134k elements / 0.7M vertices, walking 161 MB /
 * 280k elements / 1.3M vertices. Exceeding a budget discards the whole response. */
export const OSM_LIMITS = {
  tram: { bytes: 64 * MiB, elements: 300000, vertices: 1000000 },
  roads: { bytes: 192 * MiB, elements: 400000, vertices: 2000000 },
  walking: { bytes: 320 * MiB, elements: 700000, vertices: 3000000 },
};
export const WALKING_RESPONSE_LIMIT = OSM_LIMITS.walking.bytes;
const requestBody = (query) => `data=${encodeURIComponent(query)}`;
export const overpassCacheKey = (body) => createHash("sha256").update(body).digest("hex");
/** Extracts of earlier query versions. They remain a fallback until the
 * current query has been downloaded once, then they are removed. */
const LEGACY_KEYS = { "0877af51a18c2b8359d070986f1e340682fbbe980432edf9becb8a0dc7681264": "walking" };
const kindOfBody = (body) => Object.keys(OSM_QUERIES).find((kind) => requestBody(OSM_QUERIES[kind]) === body);
const metaFile = (root, key) => join(root, `${key}.meta.json`);
async function readMeta(root, key) {
  try { return JSON.parse(await readFile(metaFile(root, key), "utf8")); } catch { return null; }
}
async function writeMeta(root, key, meta) {
  const file = metaFile(root, key), temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(meta));
  await rename(temporary, file);
}

export async function cacheOverpassResponse(body, json, directory = process.env.TRANSPLAN_OSM_CACHE_DIR || "data/overpass") {
  const kind = kindOfBody(body);
  const limits = OSM_LIMITS[kind ?? "tram"];
  const parsed = JSON.parse(json);
  if (!parsed || !Array.isArray(parsed.elements) || parsed.elements.length > limits.elements || parsed.remark) throw new Error("Incomplete Overpass response");
  let vertices = 0;
  for (const element of parsed.elements) {
    if (!element || !["node", "way", "relation"].includes(element.type) || !Number.isSafeInteger(element.id) || element.id <= 0)
      throw new Error("Invalid OSM element");
    if (element.type === "node" && (!Number.isFinite(element.lon) || !Number.isFinite(element.lat)
      || Math.abs(element.lon) > 180 || Math.abs(element.lat) > 85)) throw new Error("Invalid OSM node");
    if (element.geometry !== undefined) {
      if (!Array.isArray(element.geometry) || element.geometry.length > 20000) throw new Error("Invalid OSM geometry");
      vertices += element.geometry.length;
      if (vertices > limits.vertices || element.geometry.some((p) => !p || !Number.isFinite(p.lon) || !Number.isFinite(p.lat)
        || Math.abs(p.lon) > 180 || Math.abs(p.lat) > 85)) throw new Error("Invalid OSM coordinates");
    }
    if (element.nodes !== undefined && (!Array.isArray(element.nodes) || element.nodes.length > 20000
      || element.nodes.some((id) => !Number.isSafeInteger(id) || id <= 0))) throw new Error("Invalid OSM nodes");
    if (element.tags !== undefined && (!element.tags || typeof element.tags !== "object" || Array.isArray(element.tags)
      || Object.entries(element.tags).some(([k, v]) => k.length > 256 || typeof v !== "string" || v.length > 10000))) throw new Error("Invalid OSM tags");
  }
  const root = resolve(directory);
  await mkdir(root, { recursive: true });
  const key = overpassCacheKey(body);
  const file = join(root, `${key}.json.gz`);
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, await compress(json));
  await rename(temporary, file);
  // A successful save also clears the persisted retry backoff.
  await writeMeta(root, key, { kind: kind ?? null, savedAt: Date.now(), osmBase: parsed.osm3s?.timestamp_osm_base ?? null });
  return file;
}

/** Shared bounded source used by the HTTP proxy and offline analyses. The
 * retry backoff is stored next to the extract, so restarts do not re-query. */
export function createOverpassSource({ directory = process.env.TRANSPLAN_OSM_CACHE_DIR || "data/overpass", fetcher = fetch,
  now = Date.now, maxAge = MAX_AGE, retryMs = 15 * 60 * 1000, endpoints = OVERPASS_ENDPOINTS, log = console.warn } = {}) {
  const root = resolve(directory);
  const pending = new Map();
  const keys = Object.fromEntries(Object.entries(OSM_QUERIES).map(([kind, query]) => [kind, overpassCacheKey(requestBody(query))]));
  const current = new Set(Object.values(keys));
  let cleaned;
  const kindOf = async (key) => LEGACY_KEYS[key] ?? (await readMeta(root, key))?.kind ?? null;
  async function obsolete(kind) {
    const found = [];
    for (const name of await readdir(root).catch(() => [])) {
      const match = /^([a-f0-9]{64})\.json\.gz$/.exec(name);
      if (!match || current.has(match[1]) || await kindOf(match[1]) !== kind) continue;
      const info = await stat(join(root, name)).catch(() => null);
      if (info) found.push({ key: match[1], file: join(root, name), mtimeMs: info.mtimeMs });
    }
    return found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  }
  async function remove(key) {
    await rm(join(root, `${key}.json.gz`), { force: true });
    await rm(metaFile(root, key), { force: true });
  }
  async function cleanup() {
    await mkdir(root, { recursive: true });
    for (const name of await readdir(root)) {
      // Another process may be writing; only abandoned temporaries are removed.
      if (name.endsWith(".tmp")) {
        const info = await stat(join(root, name)).catch(() => null);
        if (info && now() - info.mtimeMs > 3600000) await rm(join(root, name), { force: true });
        continue;
      }
      const match = /^([a-f0-9]{64})\.json\.gz$/.exec(name);
      if (match && !current.has(match[1]) && !await kindOf(match[1])) await remove(match[1]);
    }
  }
  async function download(kind, key, meta) {
    const query = OSM_QUERIES[kind], body = requestBody(query);
    const seconds = Math.max(25, Math.min(300, Number(/\[timeout:(\d+)\]/.exec(query)?.[1] || 25)));
    let lastError;
    for (const endpoint of endpoints) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), (seconds + TRANSFER_SECONDS) * 1000);
      try {
        const response = await fetcher(endpoint, { method: "POST", body, signal: controller.signal, redirect: "error",
          headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", Accept: "application/json",
            "User-Agent": "Transplan/1.0 (local public transport planner)" } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const saved = await cacheOverpassResponse(body, (await limitedBytes(response, OSM_LIMITS[kind].bytes)).toString("utf8"), root);
        for (const old of await obsolete(kind)) await remove(old.key);
        return saved;
      } catch (error) {
        lastError = controller.signal.aborted ? new Error("timeout") : error;
        log?.(`Overpass ${kind} via ${new URL(endpoint).host} failed: ${lastError.message}`);
      } finally { clearTimeout(timer); }
    }
    // Exponential backoff: 15 min, 30 min, 1 h, ... up to one day.
    const failures = (meta?.retryAt ? meta.failures ?? 0 : 0) + 1;
    const retryAt = now() + Math.min(retryMs * 2 ** (failures - 1), MAX_RETRY);
    await writeMeta(root, key, { ...meta, kind, failures, retryAt }).catch(() => {});
    const error = new Error(`Overpass unavailable: ${lastError?.message ?? "no endpoint"}`);
    error.retryAt = retryAt;
    throw error;
  }
  return async (kind) => {
    if (!Object.hasOwn(OSM_QUERIES, kind)) throw badRequest();
    cleaned ??= cleanup().catch((error) => { cleaned = undefined; throw error; });
    await cleaned;
    const key = keys[kind];
    const file = join(root, `${key}.json.gz`);
    const info = await stat(file).catch(() => null);
    if (info && now() - info.mtimeMs <= maxAge) return { file, stale: false };
    // Missing or expired: serve the best older copy while refreshing.
    const usable = info ? file : (await obsolete(kind))[0]?.file;
    // Check and register synchronously so concurrent callers share one attempt.
    if (!pending.has(key)) {
      if (pending.size >= 2) {
        if (!usable) throw badRequest(429);
      } else pending.set(key, (async () => {
        const meta = await readMeta(root, key);
        if (meta?.retryAt && now() < meta.retryAt) throw Object.assign(new Error("OSM retry cooldown"), { retryAt: meta.retryAt });
        return download(kind, key, meta);
      })().finally(() => pending.delete(key)));
    }
    const refresh = pending.get(key);
    if (usable) {
      void refresh?.catch(() => {});
      return { file: usable, stale: true };
    }
    await refresh;
    return { file, stale: false };
  };
}

/** Same fixed Overpass proxy in development, preview and production. */
export function createOverpassHandler({ source, now = Date.now, retryMs = 15 * 60 * 1000, ...options } = {}) {
  const getFile = source ?? createOverpassSource({ ...options, now, retryMs });
  const limit = rateLimit({ perClient: 60, global: 300, now });
  return safeHandler(async (req, res, next, url) => {
    if (url.pathname !== "/overpass") return next();
    queryParams(url);
    if (req.method !== "POST") { res.writeHead(405).end(); return; }
    limit(req);
    const input = exactObject(await readJson(req, 256), ["kind"]);
    if (typeof input.kind !== "string" || !Object.hasOwn(OSM_QUERIES, input.kind)) throw badRequest();
    try {
      const { file, stale } = await getFile(input.kind);
      const cached = await stat(file);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Encoding": "gzip",
        "Content-Length": cached.size, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "X-Transplan-Cache": stale ? "stale" : "hit" });
      createReadStream(file).on("error", () => res.destroy()).pipe(res);
    } catch (error) {
      if (error.status === 429) throw error;
      const wait = Math.max(1, Math.ceil(((error.retryAt ?? now() + retryMs) - now()) / 1000));
      if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8", "Retry-After": String(wait) })
        .end("Nie udało się pobrać danych OSM. Serwer ponowi pobieranie za chwilę.");
    }
  });
}
