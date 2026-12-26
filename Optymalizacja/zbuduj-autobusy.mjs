// The project retains the cleaned routes and uses the archived source trips.
const directions = ["outbound", "inbound"];
const days = ["weekday", "weekend"];
const previous = new Map([["405", "105"], ["420", "120"], ["469", "169"], ["476", "176"],
  ["494", "194"], ["442", "142"], ["496", "196"], ["173", "164"], ["179", "174"]]);

function run(line, direction) {
  const stops = line[direction + "StopIds"];
  const times = new Map(line.segments.filter((s) => s.direction === direction)
    .map((s) => [s.fromStopId + "|" + s.toStopId, s.travelMin]));
  const elapsed = [0];
  for (let i = 1; i < stops.length; i++) {
    const duration = times.get(stops[i - 1] + "|" + stops[i]);
    if (duration === undefined) throw new Error(`Brak odcinka na linii ${line.number} ${direction}`);
    elapsed.push(elapsed.at(-1) + duration);
  }
  return { direction, stops, elapsed };
}

function overlap(a, b) {
  let best = { length: 0, i: 0, j: 0 };
  for (let i = 0; i < a.stops.length; i++) {
    for (let j = 0; j < b.stops.length; j++) {
      let length = 0;
      while (i + length < a.stops.length && j + length < b.stops.length && a.stops[i + length] === b.stops[j + length]) length++;
      if (length > best.length) best = { length, i, j };
    }
  }
  return best;
}

function restoreSchedule(line, source) {
  if (line.gtfsSchedule) return line;
  if (!source?.gtfsSchedule) throw new Error(`Brak rozkładu źródłowego dla ${line.number}`);
  const sourceRuns = directions.map((direction) => run(source, direction));
  const mapped = directions.map((direction, index) => {
    const candidate = run(line, direction);
    const choices = sourceRuns.map((original) => ({ original, match: overlap(candidate, original) }));
    const chosen = choices[index].match.length >= choices[1-index].match.length ? choices[index] : choices[1-index];
    if (!chosen.match.length || candidate.stops[0] === chosen.original.stops[0]) return { direction, sourceDirection: chosen.original.direction, offset: 0 };
    const firstShared = candidate.stops.findIndex((id) => chosen.original.stops.includes(id));
    const sourceIndex = chosen.original.stops.indexOf(candidate.stops[firstShared]);
    return { direction, sourceDirection: chosen.original.direction,
      offset: Math.round(chosen.original.elapsed[sourceIndex] - candidate.elapsed[firstShared]) };
  });
  return { ...line, gtfsImport: source.gtfsImport,
    ...(mapped.some(({ offset }) => offset !== 0) ? { gtfsScheduleAdjusted: true } : {}), gtfsSchedule: Object.fromEntries(days.map((day) => [day,
    Object.fromEntries(mapped.map(({ direction, sourceDirection, offset }) => [direction,
      (source.gtfsSchedule[day]?.[sourceDirection] ?? []).map((t) => t + offset < 0 ? t + offset + 1440 : t + offset)
        .sort((a, b) => a - b)]))])) };
}

const dayParts = [[240, 360], [360, 540], [540, 840], [840, 1110], [1110, 1410]];
const weekendParts = [[240, 600], [600, 1140], [1140, 1410]];
const periodParts = { weekday: dayParts, weekend: weekendParts };

// Find a small adjustment of GTFS departures that reduces mean waiting on
// the common platform. Trips stay in their original period and in order.
function interleave(a, b, offsetA, offsetB, day) {
  if (a.length < 2 || b.length < 2) return b;
  const shifted = [...b];
  for (const [start, end] of periodParts[day]) {
    const fixed = a.map((t) => t + offsetA).filter((t) => t >= start - 35 && t < end + 35);
    const variable = b.map((t, i) => ({ time: t + offsetB, index: i }))
      .filter(({ time, index }) => time >= start && time < end && b[index] >= start && b[index] < end);
    if (fixed.length < 2 || variable.length < 2) continue;
    const minTime = Math.max(start, fixed[0], variable[0].time) - 5;
    const maxTime = Math.min(end, fixed.at(-1), variable.at(-1).time) + 5;
    if (maxTime - minTime < 10) continue;
    const score = (phase) => {
      const times = [...fixed, ...b.map((t, i) => t + offsetB + (indices.has(i) ? phase : 0))]
        .filter((t) => t > minTime - 120 && t < maxTime + 120).sort((x, y) => x - y);
      let total = 0;
      for (let i = 1; i < times.length; i++) {
        const lo = Math.max(minTime, times[i - 1]), hi = Math.min(maxTime, times[i]);
        if (hi > lo) total += (hi - lo) * (times[i] - (hi + lo) / 2);
      }
      return total + 0.05 * Math.abs(phase);
    };
    const indices = new Set(variable.map(({ index }) => index));
    let phase = 0, best = score(0);
    for (let trial = -4; trial <= 4; trial++) {
      const valid = variable.every(({ time, index }) => b[index] + trial >= start && b[index] + trial < end
        && time + trial >= start && time + trial < end
        && (index === 0 || b[index] + trial > shifted[index - 1] || indices.has(index - 1))
        && (index === b.length - 1 || b[index] + trial < shifted[index + 1] || indices.has(index + 1)));
      if (!valid) continue;
      const result = score(trial);
      if (result < best) { phase = trial; best = result; }
    }
    for (const { index } of variable) shifted[index] = b[index] + phase;
  }
  return shifted;
}

function coordinateFamily(family) {
  const schedules = new Map(family.map((line) => [line.id, structuredClone(line.gtfsSchedule)]));
  const links = new Map(family.map((line) => [line.id, []]));
  for (let i = 1; i < family.length; i++) {
    const branch = family[i];
    // Link to the member with the longest continuous common section.
    const options = family.slice(0, i).map((other) => ({
      other, sections: directions.map((direction) => {
        const b = run(branch, direction);
        return directions.map((d) => {
          const a = run(other, d);
          return { a, b, ...overlap(a, b) };
        }).sort((l, r) => r.length - l.length)[0];
      }).filter(({ length }) => length >= 3),
    })).sort((a, b) => b.sections.reduce((s, x) => s + x.length, 0) - a.sections.reduce((s, x) => s + x.length, 0));
    const { other, sections } = options[0];
    if (!sections.length) throw new Error(`Nie ma wspólnego odcinka ${branch.number} z rodziną`);
    for (const { a, b, i: ia, j: ib } of sections) for (const day of days) {
      const fixed = schedules.get(other.id)[day]?.[a.direction];
      const moving = schedules.get(branch.id)[day]?.[b.direction];
      if (fixed && moving) schedules.get(branch.id)[day][b.direction] = interleave(fixed, moving, a.elapsed[ia], b.elapsed[ib], day);
    }
    links.get(branch.id).push(other.id);
    links.get(other.id).push(branch.id);
  }
  return family.map((line) => {
    const gtfsSchedule = schedules.get(line.id);
    const adjusted = line.gtfsScheduleAdjusted || JSON.stringify(gtfsSchedule) !== JSON.stringify(line.gtfsSchedule);
    return { ...line, gtfsSchedule, ...(adjusted ? { gtfsScheduleAdjusted: true } : {}),
      ...(links.get(line.id).length ? { coordinatedLineIds: links.get(line.id) } : {}) };
  });
}

const isNight = (minute) => minute % 1440 < 240 || minute % 1440 >= 1410;
const hasTrips = (schedule) => Object.values(schedule).some((day) => Object.values(day).some((trips) => trips.length));

function splitDayAndNight(line) {
  const build = (night) => {
    const gtfsSchedule = Object.fromEntries(days.map((day) => [day, Object.fromEntries(directions.map((direction) =>
      [direction, (line.gtfsSchedule[day]?.[direction] ?? []).filter((minute) => isNight(minute) === night)]))]));
    const takt = Object.fromEntries(Object.entries(line.takt).map(([period, interval]) =>
      [period, period.endsWith("_night") === night ? interval : null]));
    for (const [day, period] of [["weekday", "wd_night"], ["weekend", "we_night"]]) {
      if (night && takt[period] == null && hasTrips({ [day]: gtfsSchedule[day] })) takt[period] = 60;
    }
    return hasTrips(gtfsSchedule) ? { ...line, takt, gtfsSchedule } : null;
  };
  const daytime = build(false), overnight = build(true);
  if (!daytime) return overnight ? [{ line: overnight, night: true }] : [];
  if (!overnight) return [{ line: daytime, night: false }];
  return [{ line: daytime, night: false }, { line: { ...overnight, id: overnight.id + "-noc" }, night: true, mixed: true }];
}

const express = (base) => /^[35]\d\d$/.test(base);
const trunk = (family, base) => Number(base) < 200 && family.some((line) => {
  const peak = line.takt.wd_am ?? line.takt.wd_pm ?? Infinity;
  return peak <= 20 || peak <= 30 && line.outboundStopIds.length >= 15;
});

export function buildBuses(baseline, original) {
  const originalLines = new Map(original.lines.map((line) => [line.id, line]));
  const families = new Map();
  const prepared = baseline.lines.filter((line) => line.mode === "bus")
    .map((line) => restoreSchedule(line, originalLines.get(line.id)));
  for (const line of prepared) {
    const base = line.number.match(/^\d+/)[0];
    const root = previous.get(base) ?? base;
    for (const variant of splitDayAndNight(line)) {
      const key = variant.night ? "N" + root : root;
      const family = families.get(key) ?? [];
      family.push(variant.mixed ? { ...variant.line, number: variant.line.number + " (noc)" } : variant.line);
      families.set(key, family);
    }
  }
  let mainNumber = 30, localNumber = 100, expressNumber = 1, nightNumber = 11;
  const result = [], index = {};
  for (const [root, family] of [...families].sort(([a], [b]) => a.localeCompare(b, "pl", { numeric: true }))) {
    family.sort((a, b) => a.number.localeCompare(b.number, "pl", { numeric: true }));
    const groups = [];
    for (const line of family) {
      const accepts = groups.find((members) => members.some((member) => directions.some((d) => directions.some((e) =>
        overlap(run(member, d), run(line, e)).length >= 3))));
      if (accepts) accepts.push(line);
      else groups.push([line]);
    }
    for (const group of groups) {
      const code = root.startsWith("N") ? "N" + String(nightNumber++).padStart(2, "0")
        : express(root) ? "X" + String(expressNumber++).padStart(2, "0")
          : trunk(group, root) && mainNumber <= 99 ? String(mainNumber++) : String(localNumber++);
      if (localNumber > 200) throw new Error("Wyczerpano zakres 100–199.");
      const numbered = group.map((line, i) => {
        const number = code + (group.length > 1 ? String.fromCharCode(65 + i) : "");
        index[line.number] = number;
        return { ...line, number, visible: true };
      });
      result.push(...coordinateFamily(numbered));
    }
  }
  return { lines: result, index };
}

export function spreadCityDepartures(lines) {
  for (const line of lines) {
    if (line.mode !== "bus" || !/^[3-9][0-9][A-Z]?$|^X/.test(line.number)) continue;
    for (const day of days) for (const direction of directions) {
      const old = line.gtfsSchedule[day][direction];
      const retimed = old.filter((minute) => minute < 240 || minute >= 1410);
      for (const [start, end] of periodParts[day]) {
        const trips = old.filter((minute) => minute >= start && minute < end);
        if (trips.length < 5) retimed.push(...trips);
        else {
          // Project departures evenly over the existing service span. Preserve
          // the first and last trips, trip count and period boundaries.
          const first = trips[0], last = trips.at(-1);
          retimed.push(...trips.map((_, i) => Math.round(first + (last - first) * i / (trips.length - 1))));
        }
      }
      line.gtfsSchedule[day][direction] = retimed.sort((left, right) => left - right);
    }
    line.gtfsScheduleAdjusted = true;
  }
}
