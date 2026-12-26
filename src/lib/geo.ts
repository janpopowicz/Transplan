import type { Coord, Stop } from "../types";

const R = 6371000;

export function toRad(d: number): number {
  return (d * Math.PI) / 180;
}

export function haversine(a: Coord, b: Coord): number {
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function bearing(a: Coord, b: Coord): number {
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const dLon = toRad(b[0] - a[0]);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function distToSegment(p: Coord, a: Coord, b: Coord): number {
  const len = haversine(a, b);
  if (len < 1) return haversine(p, a);
  const t = Math.max(
    0,
    Math.min(
      1,
      ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) /
        ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2),
    ),
  );
  const proj: Coord = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  return haversine(p, proj);
}

export function distToLine(p: Coord, line: Coord[]): number {
  let min = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    min = Math.min(min, distToSegment(p, line[i], line[i + 1]));
  }
  return min;
}

export function nearestPointOnLine(
  p: Coord,
  line: Coord[],
): { coord: Coord; dist: number; index: number } {
  let best = { coord: line[0], dist: Infinity, index: 0 };
  // Planar meters are within a fraction of a percent of haversine at city
  // scale; use them to skip vertices that cannot win, haversine for the rest.
  const kx = 111_195 * Math.cos(toRad(p[1]));
  const ky = 111_195;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    const t =
      len2 < 1e-18
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) /
                len2,
            ),
          );
    const x = a[0] + t * (b[0] - a[0]);
    const y = a[1] + t * (b[1] - a[1]);
    if (best.dist < Infinity && Math.hypot((x - p[0]) * kx, (y - p[1]) * ky) > best.dist * 1.02 + 1) continue;
    const coord: Coord = [x, y];
    const dist = haversine(p, coord);
    if (dist < best.dist) best = { coord, dist, index: i };
  }
  return best;
}

export function lineLength(line: Coord[]): number {
  let n = 0;
  for (let i = 0; i < line.length - 1; i++) n += haversine(line[i], line[i + 1]);
  return n;
}

export function pointAlong(line: Coord[], t: number): Coord {
  const total = lineLength(line);
  if (total === 0) return line[0];
  let target = total * t;
  for (let i = 0; i < line.length - 1; i++) {
    const d = haversine(line[i], line[i + 1]);
    if (target <= d) {
      const u = d === 0 ? 0 : target / d;
      return [
        line[i][0] + u * (line[i + 1][0] - line[i][0]),
        line[i][1] + u * (line[i + 1][1] - line[i][1]),
      ];
    }
    target -= d;
  }
  return line[line.length - 1];
}

export function sideOfHeading(origin: Coord, headingTo: Coord, p: Coord): number {
  const dx = headingTo[0] - origin[0];
  const dy = headingTo[1] - origin[1];
  const px = p[0] - origin[0];
  const py = p[1] - origin[1];
  return dx * py - dy * px;
}

export function normalizeStopName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*\((nż|nz|n\.ż\.)\)\s*/gi, "")
    .replace(/[–—]/g, "-")
    .trim();
}

/** Group key: same name, Kraków platform number at the end removed ("Bagatela 01"). */
export function stopGroupKey(name: string): string {
  return normalizeStopName(name)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l")
    .replace(/\s+\d{1,3}$/, "").trim();
}

export function stopGroupLabel(name: string): string {
  return name
    .replace(/\s*\((nż|nz|n\.ż\.)\)\s*/gi, " ")
    .replace(/\s+\d{1,3}$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function clusterStops(stops: Stop[], maxMeters: number): Stop[][] {
  const parent = stops.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => { parent[find(b)] = find(a); };
  const named = new Map<string, number[]>();
  const explicit = new Map<string, number>();
  stops.forEach((stop, i) => {
    // Manual membership must not suppress nearby matching platforms.
    if (stop.groupId) {
      const other = explicit.get(stop.groupId);
      if (other !== undefined) union(other, i);
      else explicit.set(stop.groupId, i);
    }
    // A passenger stop group spans numbered platforms in both directions.
    // This does not merge or remove catalogue entries.
    const key = stopGroupKey(stop.name);
    if (!key || key === "bez nazwy") return;
    const previous = named.get(key) ?? [];
    for (const j of previous) {
      if (haversine([stop.lon, stop.lat], [stops[j].lon, stops[j].lat]) <= maxMeters) union(j, i);
    }
    previous.push(i);
    named.set(key, previous);
  });
  const groups = new Map<number, Stop[]>();
  stops.forEach((stop, i) => {
    const root = find(i);
    const group = groups.get(root) ?? [];
    group.push(stop);
    groups.set(root, group);
  });
  const out = [...groups.values()];
  return out;
}

export function clusterCentroid(stops: Stop[]): Coord {
  let lon = 0;
  let lat = 0;
  for (const s of stops) {
    lon += s.lon;
    lat += s.lat;
  }
  const n = stops.length || 1;
  return [lon / n, lat / n];
}

export function formatTakt(v: number | null): string {
  if (v == null) return "—";
  return Number.isInteger(v) ? `${v} min` : `${v.toString().replace(".", ",")} min`;
}

export function tripsPerHour(takt: number | null): string {
  if (takt == null) return "—";
  const n = 60 / takt;
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ",");
}

export function densifyLine(line: Coord[], maxM: number): Coord[] {
  if (line.length < 2) return line.slice();
  const out: Coord[] = [line[0]];
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const d = haversine(a, b);
    const n = Math.max(1, Math.ceil(d / Math.max(1, maxM)));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out;
}

/**
 * Douglas–Peucker in local planar meters. Rendering densifies lines every few
 * meters for smooth offsets; most of those vertices are collinear and only cost
 * worker transfer, tiling and GPU time. Endpoints are always kept.
 */
export function simplifyLine(line: Coord[], toleranceM: number): Coord[] {
  if (line.length <= 2 || !(toleranceM > 0)) return line;
  const kx = 111_195 * Math.cos(toRad(line[0][1]));
  const ky = 111_195;
  const tol2 = toleranceM * toleranceM;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack: number[] = [0, line.length - 1];
  while (stack.length) {
    const last = stack.pop()!;
    const first = stack.pop()!;
    const ax = line[first][0] * kx, ay = line[first][1] * ky;
    const ex = line[last][0] * kx - ax, ey = line[last][1] * ky - ay;
    const len2 = ex * ex + ey * ey;
    let worst = -1, index = -1;
    for (let i = first + 1; i < last; i++) {
      const px = line[i][0] * kx - ax, py = line[i][1] * ky - ay;
      const t = len2 > 0 ? Math.max(0, Math.min(1, (px * ex + py * ey) / len2)) : 0;
      const d2 = (px - t * ex) ** 2 + (py - t * ey) ** 2;
      if (d2 > worst) { worst = d2; index = i; }
    }
    if (index >= 0 && worst > tol2) {
      keep[index] = 1;
      stack.push(first, index, index, last);
    }
  }
  const out: Coord[] = [];
  for (let i = 0; i < line.length; i++) if (keep[i]) out.push(line[i]);
  return out;
}

export function metersPerPixel(lat: number, zoom: number): number {
  // MapLibre uses a 512 px world tile, including when raster tiles are 256 px.
  return (78271.51696 * Math.cos(toRad(lat))) / 2 ** zoom;
}

export function pathDistances(line: Coord[]): number[] {
  const s = [0];
  for (let i = 1; i < line.length; i++) s.push(s[i - 1] + haversine(line[i - 1], line[i]));
  return s;
}

/** Shift a polyline to the right of travel by `meters[i]` at each vertex. */
export function offsetLine(line: Coord[], meters: number[]): Coord[] {
  if (line.length < 2) return line.slice();
  return line.map((p, i) => {
    const m = meters[i] ?? 0;
    if (Math.abs(m) < 0.05) return p;
    return shiftRight(line, i, m);
  });
}

/**
 * Per-vertex degrees-per-meter shift that `offsetLine` would apply. The shift is
 * linear in meters, so a line offset at many zoom levels can reuse this basis
 * with `applyOffset` instead of recomputing normals each time.
 */
export function offsetBasis(line: Coord[]): Float64Array {
  const basis = new Float64Array(line.length * 2);
  if (line.length < 2) return basis;
  for (let i = 0; i < line.length; i++) {
    const v = shiftVector(line, i);
    if (!v) continue;
    const cos = Math.cos(toRad(line[i][1]));
    basis[i * 2] = v[0] / (111320 * Math.max(0.2, cos));
    basis[i * 2 + 1] = v[1] / 110540;
  }
  return basis;
}

/** Same result as `offsetLine(line, line.map(() => meters))`, using `offsetBasis(line)`. */
export function applyOffset(line: Coord[], basis: Float64Array, meters: number): Coord[] {
  if (line.length < 2) return line.slice();
  if (Math.abs(meters) < 0.05) return line.slice();
  return line.map((p, i): Coord => [p[0] + basis[i * 2] * meters, p[1] + basis[i * 2 + 1] * meters]);
}

function shiftRight(line: Coord[], i: number, meters: number): Coord {
  const v = shiftVector(line, i);
  return v ? fromLocal([v[0] * meters, v[1] * meters], line[i]) : line[i];
}

/** Local-meter direction (scaled for miter joins) of a 1 m right shift at vertex `i`. */
function shiftVector(line: Coord[], i: number): [number, number] | null {
  const p = line[i];
  const prev = i > 0 ? line[i - 1] : p;
  const next = i < line.length - 1 ? line[i + 1] : p;
  const a = toLocal(prev, p);
  const b = toLocal(next, p);
  const inT = unit([-a[0], -a[1]]);
  const outT = unit(b);
  const t =
    i === 0
      ? outT
      : i === line.length - 1
        ? inT
        : inT && outT
          ? unit([inT[0] + outT[0], inT[1] + outT[1]])
          : (inT ?? outT);
  if (!t) return null;
  if (inT && outT && i > 0 && i < line.length - 1) {
    const nIn: [number, number] = [inT[1], -inT[0]];
    const nOut: [number, number] = [outT[1], -outT[0]];
    const sum: [number, number] = [nIn[0] + nOut[0], nIn[1] + nOut[1]];
    const sl = Math.hypot(sum[0], sum[1]);
    if (sl > 0.35) {
      const miter = 2 / sl;
      if (miter <= 3.2) return [sum[0] / sl, sum[1] / sl];
    }
  }
  return [t[1], -t[0]];
}

function toLocal(c: Coord, origin: Coord): [number, number] {
  const cos = Math.cos(toRad(origin[1]));
  return [(c[0] - origin[0]) * 111320 * cos, (c[1] - origin[1]) * 110540];
}

function fromLocal(xy: [number, number], origin: Coord): Coord {
  const cos = Math.cos(toRad(origin[1]));
  return [origin[0] + xy[0] / (111320 * Math.max(0.2, cos)), origin[1] + xy[1] / 110540];
}

function unit(v: [number, number]): [number, number] | null {
  const n = Math.hypot(v[0], v[1]);
  if (n < 0.4) return null;
  return [v[0] / n, v[1] / n];
}

export function bboxOf(line: Coord[]): [number, number, number, number] {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of line) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX, minY, maxX, maxY];
}

export function bboxesOverlap(
  a: [number, number, number, number],
  b: [number, number, number, number],
  pad = 0.0004,
): boolean {
  return (
    a[0] <= b[2] + pad &&
    a[2] >= b[0] - pad &&
    a[1] <= b[3] + pad &&
    a[3] >= b[1] - pad
  );
}
