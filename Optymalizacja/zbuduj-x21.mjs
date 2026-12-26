const days = ["weekday", "weekend"];
const directions = ["outbound", "inbound"];
const headways = [4, 5, 6, 7.5, 8, 10, 12, 15, 20, 30, 40, 60, 90, 120, 180, 240];

function transferDepartures(line, offsets) {
  const transfer = {};
  for (const day of days) {
    transfer[day] = {};
    for (const direction of directions) {
      const schedule = line.gtfsSchedule[day][direction];
      transfer[day][direction] = schedule.filter((_, index) => index % 2).map((minute) => minute + offsets[direction]);
      line.gtfsSchedule[day][direction] = schedule.filter((_, index) => index % 2 === 0);
    }
  }
  for (const [period, headway] of Object.entries(line.takt)) {
    if (headway != null) line.takt[period] = headways.reduce((best, option) =>
      Math.abs(best - 2 * headway) <= Math.abs(option - 2 * headway) ? best : option);
  }
  line.gtfsScheduleAdjusted = true;
  return transfer;
}

function combineDepartures(a, b) {
  const [first, second] = a.length > b.length ? [a, b] : [b, a];
  const result = [...first];
  for (const minute of second) {
    const possible = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6];
    const fit = (offset) => Math.min(12, ...result.map((other) => Math.abs(minute + offset - other))) - 0.43 * Math.abs(offset);
    possible.sort((left, right) => fit(right) - fit(left));
    const offset = possible.find((value) => !result.includes(minute + value));
    if (offset === undefined) throw new Error("Brak wolnej minuty dla kursu X21.");
    result.push(minute + offset);
  }
  return result.sort((left, right) => left - right);
}

export function addLagiewnickaExpress(lines, route) {
  // Keep the interleaving halves on the two source routes. The other halves
  // finance the direct connection while keeping the GTFS trip count.
  const eastLocal = lines.find((line) => line.number === "49");
  const southLocal = lines.find((line) => line.number === "126");
  const fromEast = transferDepartures(eastLocal, { outbound: 0, inbound: 0 });
  const fromSouth = transferDepartures(southLocal, { outbound: 12, inbound: 0 });
  const gtfsSchedule = Object.fromEntries(days.map((day) => [day,
    Object.fromEntries(directions.map((direction) => [direction,
      combineDepartures(fromEast[day][direction], fromSouth[day][direction])]))]));
  lines.push({
    id: "projekt-bus-x21", number: "X21", name: "Nowy Bieżanów P+R — Czerwone Maki P+R",
    mode: "bus", color: "#136c66", vehicle: "18m", visible: true,
    terminus1Id: route.outboundStopIds[0], terminus2Id: route.inboundStopIds[0],
    ...route, layoverMin: 5, gtfsSchedule, gtfsScheduleAdjusted: true,
    takt: { wd_night: null, wd_early: 30, wd_am: 20, wd_mid: 30, wd_pm: 20, wd_eve: 40,
      we_night: null, we_morn: 60, we_day: 40, we_late: 40 },
  });
}
