import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { access, constants, mkdir, stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { createOverpassHandler, createOverpassSource } from "./overpass.mjs";
import { createNetworkQualityHandler } from "./networkQuality.mjs";
import { createGeocodeHandler } from "./geocode.mjs";
import { createNetworkHandler } from "./networks.mjs";
import { createGtfsHandler, createGtfsSource } from "./gtfs.mjs";
import { noBody, queryParams, safeHandler, UUID } from "./security.mjs";

export function createAppHandler({ root = resolve("dist"), networkOptions, overpassOptions, geocodeOptions, gtfsOptions, qualityOptions } = {}) {
  root = resolve(root);
  const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
    ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2" };
  const source = createOverpassSource(overpassOptions);
  const gtfsSource = createGtfsSource(gtfsOptions);
  const data = networkOptions?.dataDir ?? resolve(process.env.TRANSPLAN_DATA_DIR || "data/networks");
  const health = safeHandler(async (req, res, next, url) => {
    if (!["/health", "/ready"].includes(url.pathname)) return next();
    queryParams(url); noBody(req);
    if (req.method !== "GET") return res.writeHead(405).end();
    res.setHeader("Cache-Control", "no-store");
    if (url.pathname === "/ready") {
      try {
        await mkdir(data, { recursive: true });
        await Promise.all([access(data, constants.W_OK | constants.X_OK | constants.R_OK),
          access(resolve(root, "index.html"), constants.R_OK), access(resolve(root, "edytor.html"), constants.R_OK), access(resolve(root, "stops.json"), constants.R_OK)]);
      } catch { return res.writeHead(503).end("unavailable"); }
    }
    res.writeHead(200).end("ok");
  });
  const handlers = [health, createGtfsHandler({ ...gtfsOptions, source: gtfsSource }), createGeocodeHandler(geocodeOptions),
    createOverpassHandler({ ...overpassOptions, source }),
    createNetworkQualityHandler({ source, enabled: process.env.TRANSPLAN_QUALITY === "1", stopsFile: resolve(root, "stops.json"), ...qualityOptions }), createNetworkHandler(networkOptions)];
  const staticFiles = safeHandler(async (req, res, _next, url) => {
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
    noBody(req);
    const home = url.pathname === "/" || url.pathname === "/index.html";
    queryParams(url, home || url.pathname === "/edytor.html" ? { network: (v) => UUID.test(v), write: (v) => UUID.test(v) } : {});
    const page = home ? (url.searchParams.has("network") ? "/edytor.html" : "/index.html") : url.pathname;
    const file = resolve(root, `.${decodeURIComponent(page)}`);
    if (!file.startsWith(root + sep)) { res.writeHead(404).end(); return; }
    let info;
    try { info = await stat(file); } catch (error) { if (error.code === "ENOENT" || error.code === "ENOTDIR") { res.writeHead(404).end(); return; } throw error; }
    if (!info.isFile()) { res.writeHead(404).end(); return; }
    // Vite emits content-hashed names under /assets/; other files revalidate cheaply.
    const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
    const headers = { "Content-Type": mime[extname(file)] || "application/octet-stream",
      "Cache-Control": extname(file) === ".html" ? "no-store" : url.pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "public, max-age=3600",
      ETag: etag, "Last-Modified": info.mtime.toUTCString() };
    if (extname(file) !== ".html" && req.headers["if-none-match"] === etag) { res.writeHead(304, headers).end(); return; }
    res.writeHead(200, { ...headers, "Content-Length": info.size });
    if (req.method === "HEAD") res.end();
    else createReadStream(file).on("error", () => res.destroy()).pipe(res);
  });
  return safeHandler(async (req, res) => {
    async function dispatch(index) {
      if (index === handlers.length) return staticFiles(req, res);
      return handlers[index](req, res, () => dispatch(index + 1));
    }
    return dispatch(0);
  });
}
export function createAppServer(options) {
  const server = createServer({ maxHeaderSize: 16384 }, createAppHandler(options));
  server.requestTimeout = 30000; server.headersTimeout = 15000; server.keepAliveTimeout = 5000;
  server.maxRequestsPerSocket = 1000;
  return server;
}
