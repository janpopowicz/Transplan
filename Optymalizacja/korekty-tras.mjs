export function applyRouteCorrections(project, corrections, stops) {
  for (const update of corrections.stopUpdates) {
    const id = project.localStops.findIndex((stop) => stop.id === update.id);
    if (id < 0) throw new Error(`Brak stanowiska ${update.id} do korekty.`);
    const stop = { ...project.localStops[id], ...update };
    project.localStops[id] = stop;
    stops.set(stop.id, stop);
  }
  for (const stop of corrections.localStops) {
    stops.set(stop.id, stop);
    project.localStops.push(stop);
  }
  for (const [number, directions] of Object.entries(corrections.routes)) {
    const line = project.lines.find((entry) => entry.number === number);
    if (!line) throw new Error(`Brak linii ${number} do korekty trasy.`);
    for (const [direction, correction] of Object.entries(directions)) {
      const field = direction + "StopIds";
      const previous = line[field];
      const first = previous.indexOf(correction.from);
      const last = previous.indexOf(correction.to, first + 1);
      if (first < 0 || last <= first) throw new Error(`Nie znaleziono odcinka ${number} ${direction}.`);
      if (correction.segments[0].fromStopId !== correction.from || correction.segments.at(-1).toStopId !== correction.to) {
        throw new Error(`Rozłączne odcinki po korekcie ${number} ${direction}.`);
      }
      line[field] = [
        ...previous.slice(0, first + 1), ...correction.segments.map((leg) => leg.toStopId), ...previous.slice(last + 1),
      ];
      const legs = line.segments.filter((leg) => leg.direction === direction);
      line.segments = [
        ...line.segments.filter((leg) => leg.direction !== direction),
        ...legs.slice(0, first), ...correction.segments, ...legs.slice(last),
      ];
    }
    line.gtfsScheduleAdjusted = true;
  }
}
