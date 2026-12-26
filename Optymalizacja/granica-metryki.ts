import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { setImmediate } from "node:timers/promises";
import { mergeStopCatalogue } from "../src/lib/stopEditing";
import { parseProposal } from "../src/lib/proposal";
import { parseWalkingNetwork } from "../src/lib/walkingNetwork";
import { prepareNetworkQualityModel, scaleNetworkQuality } from "../src/lib/networkQuality";
import { NETWORK_QUALITY_BASELINE } from "../src/lib/networkQualityBaseline";
import { COST_PER_KM } from "../src/lib/costs";
import { lineLength } from "../src/lib/geo";
import { runNetworkQuality } from "../server/networkQualityRunner.mjs";
import { periodStartMinute, periodEndMinute, scheduledMinutes } from "../src/lib/timetable";

const [proposalFile, walkFile] = process.argv.slice(2);
if (!proposalFile || !walkFile) throw new Error("Podaj plik projektu i wycinek pieszy OSM.");
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const proposal = parseProposal(await readJson(proposalFile));
const { stops, lines } = mergeStopCatalogue((await readJson("public/stops.json")).stops,
  [...proposal.localStops, ...(proposal.movedStops ?? [])], proposal.lines);

const period = "wd_am";
const reference = NETWORK_QUALITY_BASELINE;
const osm = JSON.parse(gunzipSync(await readFile(walkFile)).toString("utf8"));
if (!reference || !("proposalScoreKm2" in reference) || reference.osmTimestamp !== osm.osm3s?.timestamp_osm_base) {
  throw new Error("Użyj tego samego wycinka OSM, na którym policzono odniesienie.");
}
const network = parseWalkingNetwork(osm.elements);
const { raster } = prepareNetworkQualityModel({ stops, lines: [], network, period });
const cellKm2 = (raster.resolutionMeters / 1000) ** 2;
const totalRasterKm2 = (raster.weights?.reduce((total, weight) => total + weight, 0) ?? raster.cellCount) * cellKm2;
const walkingKm2 = reference.walkingOnlyScoreKm2;
const baselineKm2 = reference.proposalScoreKm2[period];
if (baselineKm2 == null || baselineKm2 <= walkingKm2) throw new Error("Brak skali odniesienia dla szczytu.");
const formal = 100 * (totalRasterKm2 - walkingKm2) / (baselineKm2 - walkingKm2);
console.log(JSON.stringify({ totalRasterKm2, formal, cells: raster.cellCount }));

const start = periodStartMinute(period), duration = periodEndMinute(period) - start;
const frequent = lines.filter((line) => line.gtfsSchedule
  ? Object.values(line.gtfsSchedule.weekday ?? {}).some((departures) => scheduledMinutes(departures, start, 0, duration).length)
  : (line.takt[period] ?? 0) > 0)
  .map((line) => ({
    ...line, gtfsSchedule: undefined, serviceWindows: undefined, coordinatedLineIds: undefined, coordinationId: undefined,
    departureOffsets: undefined, departureOffsetMin: 0, takt: { ...line.takt, [period]: 1 },
  }));
const result = scaleNetworkQuality(await runNetworkQuality({ stops, lines: frequent, network, period }, () => setImmediate(), () => {}, { workers: 4 }));
const peakCost = frequent.reduce((total, line) => total + line.segments.reduce((meters, segment) =>
  meters + lineLength(segment.geometry), 0) / 1000 * COST_PER_KM[line.mode] * duration, 0);
console.log(JSON.stringify({ minuteService: { scoreKm2: result.scoreKm2, index: result.normalization?.score, lines: result.activeLines, peakCost } }));
