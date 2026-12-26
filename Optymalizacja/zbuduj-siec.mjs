import { readFile, writeFile } from "node:fs/promises";
import { buildBuses, spreadCityDepartures } from "./zbuduj-autobusy.mjs";
import { addLagiewnickaExpress } from "./zbuduj-x21.mjs";
import { AVERAGE_SPEED_KMH } from "../src/constants.ts";
import { lineLength } from "../src/lib/geo.ts";
import { applyRouteCorrections } from "./korekty-tras.mjs";
import { recognizableNumbers } from "./numeracja.mjs";
import { rebuildNetwork } from "./przebuduj-siec.mjs";

const readJson = async (file) => JSON.parse(await readFile(file, "utf8"));
const baseline = await readJson("Optymalizacja/baseline_roboczy.json");
const catalogue = await readJson("public/stops.json");
const stops = new Map([...catalogue.stops, ...baseline.movedStops, ...baseline.localStops].map((s) => [s.id, s]));
const lines = new Map(baseline.lines.map((line) => [line.number, line]));
const dayPeriods = ["wd_early", "wd_am", "wd_mid", "wd_pm", "wd_eve", "we_morn", "we_day", "we_late"];
const colors = ["#b32952", "#184aa4", "#7638a7", "#2b7133", "#00716d", "#b64b16", "#9e235e", "#2350ad"];

const part = (number, dir, start, end) => ({ number, dir, start, end });
const direct = (number, reverse = false) => reverse
  ? [[part(number, "inbound")], [part(number, "outbound")]]
  : [[part(number, "outbound")], [part(number, "inbound")]];
const splice = (first, second, out, back, flipFirst = false, flipSecond = false) => {
  const [[a], [ar]] = direct(first, flipFirst);
  const [[b], [br]] = direct(second, flipSecond);
  return [[{ ...a, end: out }, { ...b, start: out }], [{ ...br, end: back }, { ...ar, start: back }]];
};

function assemble(parts, direction, id) {
  const ids = [], segments = [];
  for (const { number, dir, start, end } of parts) {
    const source = lines.get(number);
    const sequence = source[dir + "StopIds"];
    const index = (name) => sequence.findIndex((stop) => stops.get(stop)?.name === name);
    const from = start ? index(start) : 0;
    const to = end ? index(end) : sequence.length - 1;
    if (from < 0 || to <= from) throw new Error(`Invalid piece ${number} ${dir}: ${start} — ${end}`);
    const piece = sequence.slice(from, to + 1);
    if (ids.length && ids.at(-1) !== piece[0]) throw new Error(`Disconnected pieces in ${id} ${direction}`);
    ids.push(...(ids.length ? piece.slice(1) : piece));
    const legs = new Map(source.segments.filter((leg) => leg.direction === dir)
      .map((leg) => [`${leg.fromStopId}|${leg.toStopId}`, leg]));
    for (let i = 1; i < piece.length; i++) {
      const leg = legs.get(`${piece[i - 1]}|${piece[i]}`);
      if (!leg) throw new Error(`Missing leg in ${number}: ${stops.get(piece[i - 1]).name} — ${stops.get(piece[i]).name}`);
      segments.push({ ...leg, id: `${id}-${direction}-${segments.length + 1}`, direction });
    }
  }
  return { ids, segments };
}

const station = (id) => stops.get(id).stationName ?? stops.get(id).name.replace(/ (?:\d\d|Koniec)$/, "");
function tram(number, path, intervals, { night, vehicle = "33m", coordination = [], phase = 0 } = {}) {
  const id = "projekt-tram-" + number.toLowerCase();
  const out = assemble(path[0], "outbound", id);
  const back = assemble(path[1], "inbound", id);
  const headways = night ? [...night, ...Array(dayPeriods.length).fill(null)] : [null, null, ...intervals];
  return {
    id, number, name: `${station(out.ids[0])} — ${station(back.ids[0])}`,
    mode: "tram", color: colors[(Number(number.match(/\d+/)[0]) - 1) % colors.length],
    vehicle, visible: true, outboundStopIds: out.ids, inboundStopIds: back.ids,
    terminus1Id: out.ids[0], terminus2Id: back.ids[0], segments: [...out.segments, ...back.segments],
    takt: Object.fromEntries(["wd_night", "we_night", ...dayPeriods].map((p, i) => [p, headways[i]])),
    layoverMin: 5, departureOffsetMin: phase,
    ...(coordination.length ? { coordinatedLineIds: coordination.map((n) => "projekt-tram-" + n.toLowerCase()) } : {}),
  };
}

const regular = [15, 12, 12, 12, 15, 30, 20, 20];
const extra = [20, 20, 20, 15, 20, 40, 20, 30];
const pairedRuczaj = [15, 12, 12, 10, 15, 30, 12, 20];
const pairedBronowice = [15, 10, 10, 10, 15, 30, 15, 20];
const pairedAlejaPokoju = [15, 12, 12, 10, 12, 30, 15, 20];
const pairedPodgorze = [15, 10, 10, 10, 15, 20, 15, 20];
const metro = [10, 7.5, 7.5, 7.5, 10, 20, 10, 15];
const paired = (n, vehicle) => ({ coordination: [n], vehicle });

const morningPeak = {
  "3A": 7.5, "3B": 7.5, "5": 7.5,
  "9": 10, "10A": 7.5, "10B": 15, "11": 12, "12": 6, "14": 15, "15": 15,
  "16": 10, "17": 10, "19": 7.5, "20": 10,
};
// Whole-minute phases selected to reduce gaps on common platform sequences.
// The columns are morning rush, afternoon rush and Saturday daytime.
const peakPhases = {
  "1A": [[6, 6], [3, 0], [8, 8]],
  "2A": [[0, 3], [4, 9], [6, 14]],
  "3A": [[4, 2], [1, 0], [11, 4]],
  "4": [[6, 10], [4, 1], [1, 4]],
  "6A": [[14, 4], [0, 3], [0, 0]],
  "8": [[2, 2], [2, 2], [3, 4]],
  "9": [[8, 1], [5, 9], [18, 18]],
  "10A": [[9, 9], [7, 1], [6, 1]],
  "11": [[0, 0], [2, 6], [12, 18]],
  "12": [[0, 4], [2, 8], [4, 8]],
  "13": [[5, 3], [5, 5], [10, 2]],
  "14": [[0, 2], [3, 2], [19, 13]],
  "15": [[3, 10], [8, 0], [17, 19]],
  "16": [[9, 0], [6, 7], [8, 11]],
  "18": [[9, 7], [9, 8], [18, 1]],
  "19": [[0, 11], [6, 5], [6, 7]],
  "20": [[3, 1], [3, 0], [2, 3]],
};
const weekdayEvening = {
  "3A": 12, "3B": 12, "4": 7.5, "5": 12, "10A": 12, "10B": 12,
  "14": 30, "15": 30, "16": 15, "17": 15,
};
const weekdayNight = { N01: 40, N02: 40, N03: 60 };

function applyTimetableChanges(lines, changes) {
  const byNumber = new Map(lines.map((line) => [line.number, line]));
  for (const [number, change] of Object.entries(changes)) {
    const line = byNumber.get(number);
    if (!line) throw new Error(`Brak linii ${number} w projekcie rozkładu.`);
    Object.assign(line.takt, change.takt);
    if (change.departureOffsets) {
      line.departureOffsets = { ...line.departureOffsets, ...change.departureOffsets };
    }
    if (!change.weekday) continue;
    const timetable = line.gtfsSchedule?.weekday;
    if (!timetable) throw new Error(`Brak rozkładu roboczego linii ${number}.`);
    for (const [direction, { add = [], remove = [] }] of Object.entries(change.weekday)) {
      const departures = new Set(timetable[direction]);
      for (const minute of remove) {
        if (!departures.delete(minute)) throw new Error(`Brak kursu ${number} ${direction} o minucie ${minute}.`);
      }
      for (const minute of add) {
        if (departures.has(minute)) throw new Error(`Powtórzony kurs ${number} ${direction} o minucie ${minute}.`);
        departures.add(minute);
      }
      timetable[direction] = [...departures].sort((a, b) => a - b);
    }
    line.gtfsScheduleAdjusted = true;
  }
}

const trams = [
  tram("1A", direct("7A"), [12, 10, 12, 10, 12, 20, 15, 20], paired("1B", "42m")),
  tram("1B", direct("7B"), [12, 10, 12, 10, 12, 20, 15, 20], paired("1A", "42m")),
  tram("2A", direct("4"), pairedBronowice, paired("2B", "42m")),
  tram("2B", direct("64"), pairedBronowice, paired("2A", "42m")),
  tram("3A", direct("12"), pairedRuczaj, { vehicle: "42m", coordination: ["3B", "5"] }),
  tram("3B", splice("62", "22", "Os. Kolorowe 01", "Os. Kolorowe 02", true), pairedRuczaj, paired("3A", "33m")),
  tram("4", direct("3"), metro, { vehicle: "42m", phase: 2 }),
  tram("5", direct("9"), pairedRuczaj, paired("3A", "42m")),
  tram("6A", splice("13", "6", "Dworcowa 01", "Dworcowa 02"), pairedPodgorze, paired("6B", "33m")),
  tram("6B", splice("6", "13", "Dworcowa 01", "Dworcowa 02"), pairedPodgorze, paired("6A", "42m")),
  tram("8", direct("8"), [10, 5, 7.5, 5, 10, 20, 10, 15], { vehicle: "42m", phase: 2 }),
  tram("9", direct("24"), [15, 12, 12, 10, 15, 30, 20, 20], { phase: 4 }),
  tram("10A", direct("20"), [15, 10, 12, 10, 15, 30, 10, 20], paired("10B", "42m")),
  tram("10B", splice("20", "12", "Lubicz 02", "Lubicz 01"), [15, 20, 12, 10, 15, 30, 20, 20], paired("10A", "33m")),
  tram("11", direct("11", true), extra, { phase: 5 }),
  tram("12", direct("18"), [12, 7.5, 10, 7.5, 10, 20, 10, 15], { vehicle: "42m", phase: 4 }),
  tram("13", direct("10"), [15, 12, 12, 10, 15, 30, 20, 20], { phase: 6 }),
  tram("14", direct("16"), extra, { phase: 8 }),
  tram("15", splice("2", "8", "Rondo Matecznego 01", "Rondo Matecznego 02"), extra, { phase: 8 }),
  tram("16", direct("22"), pairedAlejaPokoju, { coordination: ["17"], phase: 5 }),
  tram("17", direct("1"), pairedAlejaPokoju, paired("16", "33m")),
  tram("18", direct("21"), [30, 20, 20, 20, 30, 40, 30, 40], { vehicle: "26m", phase: 8 }),
  tram("19", direct("15"), [15, 10, 12, 10, 15, 30, 15, 20], { phase: 7 }),
  tram("20", direct("17"), regular, { phase: 3 }),
  tram("N01", direct("69"), [], { night: [30, 20], phase: 2 }),
  tram("N02", direct("62"), [], { night: [30, 20], phase: 9 }),
  tram("N03", direct("64"), [], { night: [30, 20], phase: 14 }),
];
for (const line of trams) {
  const number = line.number, phases = peakPhases[number];
  line.takt.wd_am = morningPeak[number] ?? line.takt.wd_am;
  line.takt.wd_eve = weekdayEvening[number] ?? line.takt.wd_eve;
  line.takt.wd_night = weekdayNight[number] ?? line.takt.wd_night;
  if (phases) {
    const periods = ["wd_am", "wd_pm", "we_day"];
    line.departureOffsets = Object.fromEntries(phases.flatMap((phase, i) =>
      phase ? [[periods[i], { outbound: phase[0], inbound: phase[1] }]] : []));
  }
}

const [mode = "tram", output = "Optymalizacja/projekt-tramwajowy.json"] = process.argv.slice(2);
if (!["tram", "test", "full"].includes(mode)) throw new Error("Choose tram, test or full");
const busDesign = mode === "full" ? buildBuses(baseline, await readJson("Optymalizacja/do_roboty.json")) : undefined;
const buses = busDesign?.lines ?? (mode === "test" ? baseline.lines.filter((line) => line.mode === "bus") : []);
let proposal = { ...baseline, lines: [...trams, ...buses] };
if (busDesign) {
  const [x21Route, corrections] = await Promise.all([
    readJson("Optymalizacja/x21-odcinki.json"), readJson("Optymalizacja/korekty-tras.json"),
  ]);
  addLagiewnickaExpress(proposal.lines, x21Route);
  applyRouteCorrections(proposal, corrections, stops);
  const x21 = proposal.lines.find((line) => line.id === "projekt-bus-x21");
  const x12 = proposal.lines.find((line) => line.number === "X12");
  const referenceTimes = new Map();
  const pair = (leg) => leg.fromStopId + "|" + leg.toStopId;
  for (const line of baseline.lines.filter((line) => line.mode === "bus")) for (const leg of line.segments) {
    if (leg.travelTimeSource !== "gtfs-import") continue;
    const key = pair(leg);
    const matches = referenceTimes.get(key) ?? [];
    matches.push({ leg, meters: lineLength(leg.geometry) });
    referenceTimes.set(key, matches);
  }
  const x12NewLegs = new Set(Object.values(corrections.routes.X12).flatMap(({ segments }) => segments.map((leg) => leg.id)));
  for (const line of [x21, x12]) {
    line.segments = line.segments.map((leg) => {
      if (line === x12 && !x12NewLegs.has(leg.id)) return leg;
      const meters = lineLength(leg.geometry);
      // A scheduled time is transferable only between the same directed
      // platforms with a similar path length. Use the closest existing route.
      const match = (referenceTimes.get(pair(leg)) ?? [])
        .map((entry) => ({ ...entry, difference: Math.abs(entry.meters - meters) }))
        .filter(({ difference }) => difference <= meters * 0.1)
        .sort((a, b) => a.difference - b.difference || b.leg.travelMin - a.leg.travelMin)[0];
      if (match) return {
        ...leg, travelMin: match.leg.travelMin, travelTimeSource: match.leg.travelTimeSource,
        gtfsSamples: match.leg.gtfsSamples,
      };
      // Fix the estimate in the proposal so loading it cannot change the
      // evaluated timetable. Use the editor's speed and round up.
      const travelMin = Math.max(1, Math.ceil(meters / (AVERAGE_SPEED_KMH.bus * 1000 / 60)));
      return { ...leg, travelMin, travelTimeSource: "manual" };
    });
  }
  spreadCityDepartures(proposal.lines);
  // The imported 169B and 469 are the opposite directions of one service.
  const outbound = proposal.lines.find((line) => line.id === "gtfs-line-A-169-1");
  const inbound = proposal.lines.find((line) => line.id === "gtfs-line-A-469-0");
  outbound.inboundStopIds = inbound.outboundStopIds;
  outbound.segments.push(...inbound.segments.map((segment) => ({ ...segment, direction: "inbound" })));
  for (const day of ["weekday", "weekend"]) outbound.gtfsSchedule[day].inbound = inbound.gtfsSchedule[day].outbound;
  outbound.coordinatedLineIds = outbound.coordinatedLineIds?.filter((id) => id !== inbound.id);
  for (const line of proposal.lines) {
    if (line.coordinatedLineIds) line.coordinatedLineIds = line.coordinatedLineIds.filter((id) => id !== inbound.id);
  }
  proposal.lines = proposal.lines.filter((line) => line.id !== inbound.id);
  delete busDesign.index["469"];
  // Preserve the reference file's stored times when importing the project.
  // The editor otherwise recalculates automatic times from the live catalogue.
  for (const line of proposal.lines) {
    line.segments = line.segments.map((leg) =>
      leg.travelTimeSource === "auto" ? { ...leg, travelTimeSource: "manual" } : leg);
  }
  const numbers = recognizableNumbers(proposal.lines, busDesign.index);
  numbers["469"] = proposal.lines.find((line) => line.id === outbound.id).number;
  applyTimetableChanges(proposal.lines, await readJson("Optymalizacja/rozklad-projektu.json"));
  const redesign = await readJson("Optymalizacja/przebudowa-sieci.json");
  proposal = rebuildNetwork(proposal, redesign);
  for (const [source, number] of Object.entries(numbers)) numbers[source] = redesign.aliases[number] ?? number;
  await writeFile(output.replace(/\.json$/, "") + "-numery.json", JSON.stringify(numbers, null, 2) + "\n");
}
await writeFile(output, JSON.stringify(proposal) + "\n");
const tramCount = proposal.lines.filter((line) => line.mode === "tram").length;
console.log(output, tramCount, proposal.lines.length - tramCount);
