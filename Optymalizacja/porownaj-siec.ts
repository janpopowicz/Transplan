import { readFile, stat, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { setImmediate } from "node:timers/promises";
import { PERIODS } from "../src/constants";
import { dailyNetworkCost } from "../src/lib/costs";
import { scaleNetworkQuality } from "../src/lib/networkQuality";
import { NETWORK_QUALITY_BASELINE } from "../src/lib/networkQualityBaseline";
import { parseProposal } from "../src/lib/proposal";
import { mergeStopCatalogue } from "../src/lib/stopEditing";
import { parseWalkingNetwork } from "../src/lib/walkingNetwork";
import { runNetworkQuality } from "../server/networkQualityRunner.mjs";

const [candidateFile, walkingFile, periodList, output] = process.argv.slice(2);
if (!candidateFile || !walkingFile) throw new Error("Podaj plik projektu oraz plik sieci pieszej OSM.");
const requested = periodList === "cost" ? [] : periodList?.split(",") ?? PERIODS.map((period) => period.id);
const periods = requested.map((id) => {
  const period = PERIODS.find((p) => p.id === id);
  if (!period) throw new Error(`Nieznana pora ${id}`);
  return period.id;
});
const json = async (file: string) => JSON.parse(await readFile(file, "utf8"));
const catalogue = (await json("public/stops.json")).stops;
const load = async (file: string) => {
  const proposal = parseProposal(await json(file));
  const merged = mergeStopCatalogue(catalogue, [...proposal.localStops, ...(proposal.movedStops ?? [])], proposal.lines);
  const ids = new Set(merged.stops.map((s) => s.id));
  for (const line of merged.lines) if ([...line.outboundStopIds, ...line.inboundStopIds].some((id) => !ids.has(id))) {
    throw new Error(`Brak stanowiska na linii ${line.number}`);
  }
  return merged;
};
const baseline = await load("Optymalizacja/baseline_roboczy.json");
const candidate = await load(candidateFile);
const costs = Object.fromEntries((["weekday", "weekend"] as const).map((day) => {
  const reference = dailyNetworkCost(baseline.lines, day);
  const proposal = dailyNetworkCost(candidate.lines, day);
  return [day, { reference, proposal, percentChange: 100 * (proposal.cost / reference.cost - 1) }];
}));
console.log(JSON.stringify(costs));
if (!periods.length) process.exit(0);
const bytes = await readFile(walkingFile);
const osm = JSON.parse((bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes).toString("utf8"));
if (osm.remark || !Array.isArray(osm.elements)) throw new Error("Niekompletna sieć piesza OSM.");
const osmTimestamp = osm.osm3s?.timestamp_osm_base ?? null;
if (osmTimestamp !== NETWORK_QUALITY_BASELINE?.osmTimestamp) throw new Error("Użyj wycinka OSM, na którym policzono odniesienie.");
const network = parseWalkingNetwork(osm.elements);
network.fetchedAt = (await stat(walkingFile)).mtimeMs;
const results = {};
for (const period of periods) {
  const result = await runNetworkQuality({ ...candidate, network, period }, () => setImmediate(), () => {}, { workers: 4 });
  const normalized = scaleNetworkQuality(result);
  results[period] = normalized;
  console.log(period, normalized.scoreKm2.toFixed(4), normalized.normalization?.score?.toFixed(3),
    normalized.activeLines, normalized.unconnectedStops);
}
if (output) await writeFile(output, JSON.stringify({ candidate: candidateFile, osmTimestamp, costs, results }, null, 2) + "\n");
