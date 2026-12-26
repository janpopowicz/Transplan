// Seeds the server OSM cache (data/overpass) with a manually downloaded Overpass
// response, e.g. from a mirror while the public instances are overloaded:
//   npm run import:osm -- walking walking.json[.gz]
// The response is validated exactly like a live download. Use the query printed
// by `npm run import:osm -- walking --print-query` so the content matches.
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";

const [kind, path] = process.argv.slice(2);
const compiled = await build({ entryPoints: ["server/overpass.mjs"], bundle: true, platform: "node", format: "esm", write: false, logLevel: "error" });
const { cacheOverpassResponse } = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`);
const queries = await build({ entryPoints: ["src/lib/osmQueries.ts"], bundle: true, platform: "node", format: "esm", write: false, logLevel: "error" });
const { OSM_QUERIES } = await import(`data:text/javascript;base64,${Buffer.from(queries.outputFiles[0].text).toString("base64")}`);
if (!Object.hasOwn(OSM_QUERIES, kind ?? "") || !path) {
  console.error(`Usage: npm run import:osm -- <${Object.keys(OSM_QUERIES).join("|")}> <response.json[.gz]> | --print-query`);
  process.exit(2);
}
if (path === "--print-query") { process.stdout.write(OSM_QUERIES[kind]); process.exit(0); }
const bytes = await readFile(path);
const json = (bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes).toString("utf8");
const file = await cacheOverpassResponse(`data=${encodeURIComponent(OSM_QUERIES[kind])}`, json);
const osm = JSON.parse(json);
console.log(`${kind}: ${osm.elements.length} elements, OSM ${osm.osm3s?.timestamp_osm_base ?? "?"} -> ${file}`);
