import type { PeriodId } from "../constants";
import type { TransitLine } from "../types";

/** The map shows either the day network or the night network. */
export type ServiceView = "day" | "night";
const NIGHT_PERIODS: readonly PeriodId[] = ["wd_night", "we_night"];
const takts = (line: TransitLine, night: boolean) => (Object.entries(line.takt) as [PeriodId, number | null][])
  .filter(([period, takt]) => takt != null && NIGHT_PERIODS.includes(period) === night);

export const runsAtNight = (line: TransitLine) => takts(line, true).length > 0;
/** A line without any takt yet (being drawn) belongs to the day network. */
export const runsInDay = (line: TransitLine) => takts(line, false).length > 0 || !runsAtNight(line);
/** Night-only lines get their own category; lines running day and night stay with their mode. */
export const isNightLine = (line: TransitLine) => runsAtNight(line) && !runsInDay(line);
export const inView = (line: TransitLine, view: ServiceView) => view === "night" ? runsAtNight(line) : runsInDay(line);

const cache = new WeakMap<readonly TransitLine[], Partial<Record<ServiceView, TransitLine[]>>>();
/** Lines as the map draws them in a view: other lines hidden, and in the night
 * view the width follows the night takt. Stable per (lines, view) for caches. */
export function linesForView(lines: readonly TransitLine[], view: ServiceView): TransitLine[] {
  const entry = cache.get(lines) ?? {};
  if (entry[view]) return entry[view]!;
  const result = lines.map((line) => {
    if (!inView(line, view)) return line.visible ? { ...line, visible: false } : line;
    if (view === "day" || !runsInDay(line)) return line;
    return { ...line, takt: Object.fromEntries(Object.entries(line.takt).map(([period, takt]) =>
      [period, NIGHT_PERIODS.includes(period as PeriodId) ? takt : null])) as TransitLine["takt"] };
  });
  entry[view] = result; cache.set(lines, entry);
  return result;
}
