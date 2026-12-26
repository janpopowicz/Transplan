import { FROZEN_HASH } from "./reference.mjs";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { gunzip } from "node:zlib";
import { promisify } from "node:util";
import { setImmediate } from "node:timers/promises";
import { PERIODS } from "../src/constants.ts";
import { parseProposal, MAX_PROPOSAL_BYTES } from "../src/lib/proposal.ts";
import { mergeStopCatalogue } from "../src/lib/stopEditing.ts";
import { parseWalkingNetwork } from "../src/lib/walkingNetwork.ts";
import { runNetworkQuality } from "./networkQualityRunner.mjs";
import { scaleNetworkQuality, NETWORK_QUALITY_METRIC } from "../src/lib/networkQuality.ts";
import { GTFS_QUALITY_BASELINE, NETWORK_QUALITY_BASELINE } from "../src/lib/networkQualityBaseline.ts";
import { NETWORK_QUALITY_PLACES, NETWORK_QUALITY_CATALOG_VERSION } from "../src/lib/networkQualityPlaces.ts";
import { createOverpassSource, WALKING_RESPONSE_LIMIT } from "./overpass.mjs";
import { badRequest, exactObject, json, noBody, queryParams, rateLimit, readJson, safeHandler } from "./security.mjs";

const decompress = promisify(gunzip);
const signature = (info) => `${info.ino}:${info.size}:${info.mtimeMs}`;

/** Hidden analysis API. One running job per process, four cached results and no
 * unbounded queue. Identical snapshots share work; HTTP polling avoids keeping
 * a connection open for an entire city-wide calculation. The default scale
 * uses the stored offline baseline, so a request evaluates only the project. */
export function createNetworkQualityHandler({ source = createOverpassSource(), stopsFile = resolve("public/stops.json"),
  enabled = true, frozenFile = process.env.TRANSPLAN_FROZEN_WALKING,
  now = Date.now, calculate = runNetworkQuality, places = NETWORK_QUALITY_PLACES,
  baseline = NETWORK_QUALITY_BASELINE, gtfsBaseline = GTFS_QUALITY_BASELINE } = {}) {
  const starts = rateLimit({ perClient: 6, global: 12, now });
  const reads = rateLimit({ perClient: 120, global: 600, now });
  const jobs = new Map();
  let active = false, walkingCache, catalogueCache;
  async function context(frozen) {
    let file, stale;
    if (frozen) { file = frozenFile; stale = false; }
    else {
      try { ({ file, stale } = await source("walking")); } catch { throw badRequest(502); }
    }
    const [walkInfo, stopInfo] = await Promise.all([stat(file), stat(stopsFile)]).catch((error) => {
      if (frozen) throw badRequest(503);
      throw error;
    });
    const walkVersion = (frozen ? "fixed:" : "live:") + signature(walkInfo), stopVersion = signature(stopInfo);
    if (walkingCache?.version !== walkVersion) {
      const bytes = await readFile(file);
      const walkingHash = createHash("sha256").update(bytes).digest("hex");
      if (frozen && walkingHash !== FROZEN_HASH) throw badRequest(503);
      const data = JSON.parse(await decompress(bytes, { maxOutputLength: WALKING_RESPONSE_LIMIT }));
      const network = parseWalkingNetwork(data.elements);
      if (!network.edges.length) throw badRequest(502);
      network.fetchedAt = walkInfo.mtimeMs;
      walkingCache = { version: walkVersion, network, walkingHash, osmTimestamp: data.osm3s?.timestamp_osm_base ?? null };
    }
    if (catalogueCache?.version !== stopVersion) {
      const bytes = await readFile(stopsFile);
      const data = JSON.parse(bytes);
      if (data.version !== 1 || !Array.isArray(data.stops)) throw badRequest(502);
      catalogueCache = { version: stopVersion, stops: data.stops, sha256: createHash("sha256").update(bytes).digest("hex") };
    }
    return { network: walkingCache.network, walkingHash: walkingCache.walkingHash, osmTimestamp: walkingCache.osmTimestamp,
      stops: catalogueCache.stops, stopCatalogueSha256: catalogueCache.sha256, stale, walkVersion, stopVersion };
  }
  return safeHandler(async (req, res, next, url) => {
    if (url.pathname !== "/api/network-quality" && !url.pathname.startsWith("/api/network-quality/")) return next();
    queryParams(url);
    if (req.method === "GET") {
      noBody(req);
      if (url.pathname === "/api/network-quality/config") return json(res, 200, { enabled, frozen: enabled && !!frozenFile });
      if (!enabled) throw badRequest(403);
      reads(req);
      if (url.pathname === "/api/network-quality/places") return json(res, 200,
        { catalogVersion: NETWORK_QUALITY_CATALOG_VERSION, places });
      const match = /^\/api\/network-quality\/([a-f0-9]{64})$/.exec(url.pathname);
      const job = match && jobs.get(match[1]);
      if (!job || now() - job.updatedAt > 15 * 60_000 && job.status !== "running") return json(res, 404, { error: "Analysis not found" });
      if (job.status === "running") res.setHeader("Retry-After", "1");
      return json(res, job.status === "running" ? 202 : job.status === "failed" ? 502 : 200, job);
    }
    if (req.method !== "POST" || url.pathname !== "/api/network-quality") {
      res.setHeader("Allow", url.pathname === "/api/network-quality" ? "POST" : "GET");
      return json(res, 405, { error: "Method not allowed" });
    }
    if (!enabled) throw badRequest(403);
    starts(req);
    const input = exactObject(await readJson(req, MAX_PROPOSAL_BYTES), ["proposal", "period", "scale"], ["proposal", "period"]);
    if (!PERIODS.some((p) => p.id === input.period)) throw badRequest();
    const scale = input.scale ?? "proposal";
    if (scale !== "raw" && scale !== "gtfs" && scale !== "proposal") throw badRequest();
    const reference = scale === "raw" ? null : scale === "gtfs" ? gtfsBaseline : baseline;
    let proposal;
    try { proposal = parseProposal(input.proposal); } catch { throw badRequest(); }
    const snapshotKey = createHash("sha256").update(JSON.stringify({ proposal, period: input.period, scale,
      baseline: reference?.computedAt ?? null })).digest("hex");
    // Deduplicate an in-flight calculation before loading or parsing any OSM.
    const pending = [...jobs.values()].find((job) => job.status === "running" && job.snapshotKey === snapshotKey);
    if (pending) return json(res, 202, pending);
    if (active) throw badRequest(429);
    active = true;
    try {
      const frozen = scale === "proposal" && !!frozenFile;
      const ctx = await context(frozen);
      if (frozen && (!reference || reference.osmTimestamp !== ctx.osmTimestamp ||
        reference.stopCatalogueSha256 !== ctx.stopCatalogueSha256)) throw badRequest(503);
      const id = createHash("sha256").update(`${snapshotKey}:${ctx.walkVersion}:${ctx.stopVersion}:${NETWORK_QUALITY_CATALOG_VERSION}:${NETWORK_QUALITY_METRIC}`).digest("hex");
      const cached = jobs.get(id);
      if (cached?.status === "done" && now() - cached.updatedAt <= 15 * 60_000) { active = false; return json(res, 200, cached); }
      const merged = mergeStopCatalogue(ctx.stops, [...proposal.localStops, ...(proposal.movedStops ?? [])], proposal.lines);
      const stopIds = new Set(merged.stops.map((s) => s.id));
      if (merged.lines.some((line) => [...line.outboundStopIds, ...line.inboundStopIds,
        ...line.segments.flatMap((s) => [s.fromStopId, s.toStopId])].some((id) => !stopIds.has(id)))) throw badRequest();
      while (jobs.size >= 4) jobs.delete(jobs.keys().next().value);
      const totalOrigins = places.reduce((sum, p) => sum + p.points.length, 0);
      const job = { id, snapshotKey, status: "running", phase: "network", completedOrigins: 0,
        totalOrigins, walkingStale: ctx.stale, updatedAt: now() };
      jobs.set(id, job);
      // Start after the 202 response; the default runner uses a CPU worker.
      void (async () => {
        try {
          await setImmediate();
          const result = await calculate({ ...merged, period: input.period, network: ctx.network, places },
            () => setImmediate(), (completed) => { job.completedOrigins = completed; });
          job.result = scale === "raw" ? result : scaleNetworkQuality(result, reference, scale);
          if (reference && job.result.normalization) {
            job.result.normalization.baselineDataMatch = !!reference.osmTimestamp && reference.osmTimestamp === ctx.osmTimestamp
              && (scale !== "proposal" || ctx.walkingHash === FROZEN_HASH)
              && (!reference.stopCatalogueSha256 || reference.stopCatalogueSha256 === ctx.stopCatalogueSha256);
            if (!job.result.normalization.baselineDataMatch) job.result.normalization.score = null;
          }
          job.status = "done";
        } catch { job.status = "failed"; job.error = "Nie udało się obliczyć jakości sieci."; }
        finally { job.updatedAt = now(); active = false; }
      })();
      res.setHeader("Location", `/api/network-quality/${id}`);
      res.setHeader("Retry-After", "1");
      return json(res, 202, job);
    } catch (error) { active = false; throw error; }
  });
}
