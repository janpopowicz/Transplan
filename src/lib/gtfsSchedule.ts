import type { TransitLine } from "../types";

/** Fields whose change means the line no longer runs by the imported timetable. */
const SERVICE_FIELDS = ["takt", "departureOffsetMin", "departureOffsets", "serviceWindows", "coordinatedLineIds", "coordinationId",
  "outboundStopIds", "inboundStopIds", "terminus1Id", "terminus2Id"] as const;

/** An edited line keeps the same `gtfsSchedule` object (spread copy); a freshly
 * imported or loaded line brings a new one. Only edits of the service itself —
 * takt, phases, service windows, coordination or the stop sequence — switch a
 * line from its real GTFS timetable to the takt model; renaming, recolouring,
 * the vehicle or travel times keep the real departures. Returns `next` itself
 * when nothing changes. */
export function dropEditedSchedules(previous: readonly TransitLine[], next: TransitLine[]): TransitLine[] {
  if (previous === next) return next;
  const before = new Map(previous.map((line) => [line.id, line]));
  let changed = false;
  const lines = next.map((line) => {
    const old = before.get(line.id);
    if (!line.gtfsSchedule || !old || old === line || old.gtfsSchedule !== line.gtfsSchedule) return line;
    if (!SERVICE_FIELDS.some((field) => JSON.stringify(old[field]) !== JSON.stringify(line[field]))) return line;
    changed = true;
    const { gtfsSchedule: _schedule, gtfsScheduleAdjusted: _adjusted, ...takt } = line;
    return takt;
  });
  return changed ? lines : next;
}
