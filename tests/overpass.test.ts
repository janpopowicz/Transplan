import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cacheOverpassResponse, createOverpassHandler, createOverpassSource, OVERPASS_ENDPOINTS } from "../server/overpass.mjs";
import { OSM_QUERIES } from "../src/lib/osmQueries";
import { fetchOsmRoads, fetchTramTracks, packRoads, unpackRoads } from "../src/lib/overpass";

async function serve(directory: string, fetcher: typeof fetch, options = {}) {
  const handler = createOverpassHandler({ directory, fetcher, log: null, ...options });
  const server = createServer((req, res) => { void handler(req, res, () => res.writeHead(404).end()); });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  return { url: `http://127.0.0.1:${address.port}/overpass`,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
const options = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "tram" }) };
const payload = { elements: [{ type: "node", id: 1, lat: 50.06, lon: 19.94 }] };

test("production Overpass proxy identifies the app, shares downloads and reuses compressed cache after restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "transplan-overpass-"));
  let calls = 0;
  const fetcher: typeof fetch = async (_url, init) => {
    calls++;
    assert.match(String((init!.headers as Record<string, string>)["User-Agent"]), /Transplan/);
    assert.equal(init!.body, `data=${encodeURIComponent(OSM_QUERIES.tram)}`);
    return new Response(JSON.stringify(payload));
  };
  let service = await serve(directory, fetcher);
  try {
    const results = await Promise.all([fetch(service.url, options), fetch(service.url, options)]);
    for (const result of results) {
      assert.equal(result.status, 200);
      assert.equal(result.headers.get("content-encoding"), "gzip");
      assert.deepEqual(await result.json(), payload);
    }
    assert.equal(calls, 1);
    await service.close();
    service = await serve(directory, async () => { throw new Error("Network must not be used for a cached extract"); });
    assert.deepEqual(await (await fetch(service.url, options)).json(), payload);
    assert.equal((await fetch(service.url)).status, 405);
    assert.equal((await fetch(service.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: "invalid" })).status, 400);
  } finally { await service.close(); await rm(directory, { recursive: true, force: true }); }
});

test("incomplete OSM responses never poison the server cache", async () => {
  const directory = await mkdtemp(join(tmpdir(), "transplan-overpass-error-"));
  const service = await serve(directory, async () => new Response(JSON.stringify({ elements: [], remark: "timeout" })));
  try {
    assert.equal((await fetch(service.url, options)).status, 502);
    assert.deepEqual((await readdir(directory)).filter((name) => name.endsWith(".gz")), []);
  } finally { await service.close(); await rm(directory, { recursive: true, force: true }); }
});

test("expired OSM cache serves the last good extract during an outage without repeated upstream requests", async () => {
  const directory = await mkdtemp(join(tmpdir(), "transplan-overpass-stale-"));
  let clock = Date.now(), calls = 0;
  const file = await cacheOverpassResponse(`data=${encodeURIComponent(OSM_QUERIES.tram)}`, JSON.stringify(payload), directory);
  const old = new Date(clock - 8 * 24 * 3600000);
  await utimes(file, old, old);
  const service = await serve(directory, async () => { calls++; throw new Error("offline"); }, { now: () => clock });
  try {
    for (let i = 0; i < 3; i++) {
      const response = await fetch(service.url, options);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("X-Transplan-Cache"), "stale");
      assert.deepEqual(await response.json(), payload);
    }
    assert.equal(calls, OVERPASS_ENDPOINTS.length); // One attempt across all providers.
    clock += 15 * 60000;
    assert.deepEqual(await (await fetch(service.url, options)).json(), payload);
    assert.equal(calls, 2 * OVERPASS_ENDPOINTS.length);
    assert.equal((await readdir(directory)).filter((name) => name.endsWith(".gz")).length, 1);
  } finally { await service.close(); await rm(directory, { recursive: true, force: true }); }
});

test("OSM cold-cache failures respect the retry cooldown", async () => {
  const directory = await mkdtemp(join(tmpdir(), "transplan-overpass-cooldown-"));
  let clock = Date.now(), calls = 0;
  const service = await serve(directory, async () => { calls++; throw new Error("offline"); }, { now: () => clock });
  try {
    const first = await fetch(service.url, options);
    assert.equal(first.status, 502);
    assert.equal(first.headers.get("Retry-After"), "900");
    assert.equal((await fetch(service.url, options)).status, 502);
    assert.equal(calls, OVERPASS_ENDPOINTS.length);
    clock += 15 * 60000;
    const second = await fetch(service.url, options);
    assert.equal(second.status, 502);
    assert.equal(calls, 2 * OVERPASS_ENDPOINTS.length);
    assert.equal(second.headers.get("Retry-After"), "1800"); // Backoff doubles.
  } finally { await service.close(); await rm(directory, { recursive: true, force: true }); }
});

test("OSM retry backoff survives a server restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "transplan-overpass-restart-"));
  let clock = Date.now(), calls = 0;
  const failing = async () => { calls++; throw new Error("offline"); };
  try {
    await assert.rejects(createOverpassSource({ directory, fetcher: failing, now: () => clock, log: null })("tram"));
    assert.equal(calls, OVERPASS_ENDPOINTS.length);
    const restarted = createOverpassSource({ directory, fetcher: failing, now: () => clock, log: null });
    await assert.rejects(restarted("tram"), /cooldown/);
    assert.equal(calls, OVERPASS_ENDPOINTS.length, "a restart must not query Overpass again during the backoff");
    clock += 15 * 60000;
    await assert.rejects(restarted("tram"));
    assert.equal(calls, 2 * OVERPASS_ENDPOINTS.length);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("a later mirror is used when the first Overpass instance fails", async () => {
  const directory = await mkdtemp(join(tmpdir(), "transplan-overpass-mirror-"));
  const hosts: string[] = [];
  const fetcher: typeof fetch = async (url) => {
    hosts.push(new URL(String(url)).host);
    return hosts.length === 1 ? new Response("busy", { status: 504 }) : new Response(JSON.stringify(payload));
  };
  try {
    const { file } = await createOverpassSource({ directory, fetcher, log: null })("tram");
    assert.ok(file.endsWith(".json.gz"));
    assert.deepEqual(hosts, OVERPASS_ENDPOINTS.slice(0, 2).map((url) => new URL(url).host));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("an extract of an older query version is kept and served until the new query succeeds", async () => {
  const directory = await mkdtemp(join(tmpdir(), "transplan-overpass-legacy-"));
  const legacy = join(directory, "0877af51a18c2b8359d070986f1e340682fbbe980432edf9becb8a0dc7681264.json.gz");
  const unknown = join(directory, `${"e".repeat(64)}.json.gz`);
  await writeFile(legacy, gzipSync(JSON.stringify(payload)));
  await writeFile(unknown, "unidentified");
  let online = false;
  const fetcher: typeof fetch = async () => { if (!online) throw new Error("offline"); return new Response(JSON.stringify(payload)); };
  try {
    const source = createOverpassSource({ directory, fetcher, log: null });
    const first = await source("walking");
    assert.equal(first.file, legacy);
    assert.equal(first.stale, true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok((await readdir(directory)).includes(legacy.split("/").at(-1)!), "the old extract survives a failed refresh");
    assert.ok(!(await readdir(directory)).includes(unknown.split("/").at(-1)!));
    online = true;
    const later = createOverpassSource({ directory, fetcher, log: null, now: () => Date.now() + 16 * 60000 });
    await later("walking");
    await new Promise((resolve) => setTimeout(resolve, 50));
    const current = await later("walking");
    assert.equal(current.stale, false);
    assert.notEqual(current.file, legacy);
    assert.ok(!(await readdir(directory)).includes(legacy.split("/").at(-1)!), "replaced after a successful download");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("road and tram downloads cannot bypass the server cache when the server fails", async () => {
  const original = globalThis.fetch;
  const urls: unknown[] = [];
  globalThis.fetch = async (url) => { urls.push(url); return new Response("unavailable", { status: 502 }); };
  try {
    await assert.rejects(fetchOsmRoads(), /OSM/);
    await assert.rejects(fetchTramTracks(), /OSM/);
    assert.deepEqual(urls, ["/overpass", "/overpass"]);
  } finally { globalThis.fetch = original; }
});

test("packed browser road cache restores identical tracks", () => {
  const roads = [
    { id: "osm-road-7", geometry: [[19.9, 50.05], [19.91, 50.06], [19.92, 50.061]] as [number, number][], construction: false, source: "osm" as const, kind: "road" as const, osmId: 7 },
    { id: "osm-road-9007199254", geometry: [[20.0, 50.0], [20.01, 50.01]] as [number, number][], construction: true, source: "osm" as const, kind: "road" as const, osmId: 9007199254 },
  ];
  const packed = packRoads(roads, 1234);
  assert.equal(packed.at, 1234);
  assert.equal(packed.coords.length, 10);
  assert.deepEqual(unpackRoads(packed), roads);
});
