import { existsSync } from "node:fs";
import { defineConfig, type Connect } from "vite";
import react from "@vitejs/plugin-react";
import { createGeocodeHandler } from "./server/geocode.mjs";
import { createNetworkHandler } from "./server/networks.mjs";
import { createOverpassHandler, createOverpassSource } from "./server/overpass.mjs";
import { createNetworkQualityHandler } from "./server/networkQuality.mjs";

import { securityHeaders } from "./server/security.mjs";
import { createGtfsHandler, createGtfsSource } from "./server/gtfs.mjs";
const devHeaders = { ...securityHeaders, "Content-Security-Policy": securityHeaders["Content-Security-Policy"]
  .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace("connect-src 'self'", "connect-src 'self' ws:") };

function analysisHandlers() {
  const source = createOverpassSource();
  const gtfsSource = createGtfsSource();
  const reference = "data/reference/walking.json.gz";
  const frozenFile = process.env.TRANSPLAN_FROZEN_WALKING ?? (existsSync(reference) ? reference : "");
  return [createGtfsHandler({ source: gtfsSource }), createOverpassHandler({ source }), createNetworkQualityHandler({ source, frozenFile })];
}

// Shared links from previous releases still open the editor directly.
const routeShared: Connect.NextHandleFunction = (req, _res, next) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (["/", "/index.html"].includes(url.pathname) && url.searchParams.has("network"))
    req.url = "/edytor.html" + url.search;
  next();
};

export default defineConfig({
  build: { rollupOptions: { input: ["index.html", "edytor.html"] } },
  plugins: [react(), {
    name: "transplan-networks",
    configureServer(server) {
      server.middlewares.use((_req, res, next) => { for (const [key, value] of Object.entries(devHeaders)) res.setHeader(key, value); next(); });
      server.middlewares.use(routeShared);
      server.middlewares.use(createGeocodeHandler());
      for (const handler of analysisHandlers()) server.middlewares.use(handler);
      server.middlewares.use(createNetworkHandler());
    },
    configurePreviewServer(server) {
      server.middlewares.use(routeShared);
      server.middlewares.use(createGeocodeHandler());
      for (const handler of analysisHandlers()) server.middlewares.use(handler);
      server.middlewares.use(createNetworkHandler());
    },
  }],
  preview: { host: "127.0.0.1", headers: securityHeaders },
  resolve: {
    alias: {
      "@": "/src",
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    headers: devHeaders,
  },
});
