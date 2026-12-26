import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import type { Coord, LineSegment } from "../src/types";
import { parseProposal } from "../src/lib/proposal";
import { buildDailyTimetable } from "../src/lib/timetable";

const METERS_X = 71450;
const METERS_Y = 111195;
const GRID = 60;
const STEP = 2.5;
const MAX_SNAP = 15;
const LIMIT = 44;
const PEAKS = [[360, 540], [840, 1110]] as const;

interface Way {
  id: string;
  oneway: boolean;
  points: Coord[];
}
interface TrackPiece {
  way: string;
  start: Coord;
  end: Coord;
  x: number;
  y: number;
  dx: number;
  dy: number;
  len: number;
  oneway: boolean;
}
interface TrackVisit { piece: number; turn: 1 | -1; elapsed: number }
type DirectionLoad = [number, number];
type TrackLoad = [DirectionLoad, DirectionLoad];
interface Passage { time: number; line: string }
interface GeometryGap { geometry: Coord[]; elapsed: number }
interface Unmatched { geometry: Coord[]; passes: Passage[] }
const [projectPath, osmPath, outputPath] = process.argv.slice(2);
if (!projectPath || !osmPath || !outputPath) throw new Error("Podaj projekt, plik OSM torów i ścieżkę GeoJSON.");
const project = parseProposal(JSON.parse(await readFile(projectPath, "utf8")));
const raw = await readFile(osmPath);
const osm = JSON.parse((raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString("utf8"));
if (osm.remark || !Array.isArray(osm.elements)) throw new Error("Niekompletna sieć torowa.");

const ways: Way[] = osm.elements.flatMap((element) => {
  const id = "osm-way-" + element.id, tags = element.tags ?? {};
  const closed = project.constructionOverrides[id] ?? tags.railway !== "tram";
  if (element.type !== "way" || closed || !element.geometry?.length) return [];
  const points: Coord[] = element.geometry.map(({lon,lat}) => [lon, lat]);
  if (tags.oneway === "-1") points.reverse();
  return [{ id, oneway: ["yes", "1", "-1"].includes(tags.oneway), points }];
});
for (const track of project.localTracks) {
  if (track.kind !== "road" && !(project.constructionOverrides[track.id] ?? track.construction)) {
    ways.push({ id: track.id, oneway: false, points: track.geometry });
  }
}

const pieces: TrackPiece[] = [];
const cells = new Map<string, number[]>();
for (const {id,points,oneway} of ways) for (let i=1; i<points.length; i++) {
  const start=points[i-1], end=points[i];
  const x=start[0]*METERS_X, y=start[1]*METERS_Y;
  const dx=end[0]*METERS_X-x, dy=end[1]*METERS_Y-y;
  const len=Math.hypot(dx,dy);
  if (len < 0.2) continue;
  const index = pieces.push({way:id,start,end,x,y,dx,dy,len,oneway})-1;
  for (let a=Math.floor((Math.min(x,x+dx)-MAX_SNAP)/GRID); a<=Math.floor((Math.max(x,x+dx)+MAX_SNAP)/GRID); a++) {
    for (let b=Math.floor((Math.min(y,y+dy)-MAX_SNAP)/GRID); b<=Math.floor((Math.max(y,y+dy)+MAX_SNAP)/GRID); b++) {
      const cell = a + "|" + b;
      if (!cells.has(cell)) cells.set(cell,[]);
      cells.get(cell)!.push(index);
    }
  }
}

function match(x: number, y: number, ux: number, uy: number) {
  const candidates = cells.get(Math.floor(x/GRID) + "|" + Math.floor(y/GRID)) ?? [];
  let cost = Infinity, piece = -1, turn: 1 | -1 = 1, centerMeters = Infinity;
  for (const index of candidates) {
    const track = pieces[index];
    const along = (ux*track.dx + uy*track.dy)/track.len;
    if (Math.abs(along) < 0.85 || (track.oneway && along < 0)) continue;
    const fraction = ((x-track.x)*track.dx+(y-track.y)*track.dy)/(track.len*track.len);
    if (fraction < 0 || fraction > 1) continue;
    const t = fraction;
    const dist = Math.hypot(x-track.x-t*track.dx,y-track.y-t*track.dy);
    if (dist > MAX_SNAP) continue;
    const value = dist + 9*(1-Math.abs(along));
    if (value >= cost) continue;
    cost = value;
    piece = index;
    turn = along > 0 ? 1 : -1;
    centerMeters = Math.abs(fraction-0.5)*track.len;
  }
  return {piece,turn,centerMeters};
}

const unmapped = new Map<string, Unmatched>();
const traceCache = new Map<string, {visits:TrackVisit[]; meters:number; missed:number; gaps:GeometryGap[]}>();
const samePoint = (a: Coord, b: Coord) =>
  Math.hypot((a[0]-b[0])*METERS_X, (a[1]-b[1])*METERS_Y) < 0.6;

function removePlatformSpurs(segments: LineSegment[]) {
  const result = segments.map((segment) => ({ ...segment, geometry: segment.geometry.slice() }));
  for (let i=1; i<result.length; i++) {
    const a=result[i-1].geometry, b=result[i].geometry;
    let n=0;
    while (n<Math.min(a.length-2,b.length-2) && samePoint(a[a.length-1-n],b[n])) n++;
    if (n<2) continue;
    // The editor sometimes draws the platform as a spur and immediately
    // returns over the same rail. Its runtime is in the timetable, but the
    // out-and-back geometry must not be counted as two extra tram passages.
    result[i-1].geometry=a.slice(0,a.length-n+1);
    result[i].geometry=b.slice(n-1);
  }
  return result;
}

function trace(segment: LineSegment) {
  const key = JSON.stringify([segment.geometry,segment.travelMin]);
  const saved = traceCache.get(key);
  if (saved) return saved;
  const visits: TrackVisit[] = [], gaps: GeometryGap[] = [];
  let meters=0, missed=0;
  const lengths = segment.geometry.slice(1).map(([x,y],i) =>
    Math.hypot((x-segment.geometry[i][0])*METERS_X,(y-segment.geometry[i][1])*METERS_Y));
  const fullLength=lengths.reduce((a,b)=>a+b,0);
  for (const [i,len] of lengths.entries()) {
    if (len < 0.001) continue;
    const [a,b] = segment.geometry.slice(i,i+2), chunks = Math.ceil(len/STEP);
    const dx=(b[0]-a[0])*METERS_X, dy=(b[1]-a[1])*METERS_Y;
    const coord = (fraction:number):Coord => [a[0]+fraction*(b[0]-a[0]),a[1]+fraction*(b[1]-a[1])];
    for (let j=0; j<chunks; j++) {
      const t=(j+0.5)/chunks;
      const elapsed = segment.travelMin*(meters+t*len)/fullLength;
      const {piece,turn,centerMeters} = match(a[0]*METERS_X+t*dx,a[1]*METERS_Y+t*dy,dx/len,dy/len);
      if (piece < 0) {
        missed += len/chunks;
        const start = coord(j/chunks), end = coord((j+1)/chunks);
        const last = gaps.at(-1);
        if (last && samePoint(last.geometry.at(-1)!, start)) last.geometry.push(end);
        else gaps.push({geometry:[start,end],elapsed});
        continue;
      }
      if (centerMeters > len/(2*chunks) + 0.65) continue;
      if (visits.at(-1)?.piece===piece && visits.at(-1)?.turn===turn) continue;
      visits.push({piece,turn,elapsed});
    }
    meters += len;
  }
  const result = {visits,meters,missed,gaps};
  traceCache.set(key,result);
  return result;
}

const lines = project.lines.filter((line) => line.mode === "tram");
const byLine = new Map(lines.map((line) => [line.id,line]));
const passes = new Map<number, Passage[]>();
const traversals = new Map<string,{ crossings: TrackVisit[]; gaps: GeometryGap[] }>();
let totalMeters=0, missedMeters=0;
for (const run of buildDailyTimetable(lines,"weekday")) {
  if (!run.departures.some((t)=>t<1110&&t+run.elapsed.at(-1)!>=360)) continue;
  const line=byLine.get(run.lineId)!;
  const key=JSON.stringify([run.lineId,run.direction,run.stops]);
  let traversal=traversals.get(key);
  if (!traversal) {
    traversal={crossings:[],gaps:[]};
    traversals.set(key,traversal);
    const segments = line.segments.filter((seg)=>seg.direction===run.direction);
    const ordered = run.stops.slice(0,-1).map((from,i)=>{
      const s=segments.find((leg)=>leg.fromStopId===from&&leg.toStopId===run.stops[i+1]);
      if (!s) throw new Error("Brak odcinka na linii " + line.number);
      return s;
    });
    for (const [i,s] of removePlatformSpurs(ordered).entries()) {
      const {visits,meters,missed,gaps}=trace(s);
      totalMeters+=meters;
      missedMeters+=missed;
      for (const gap of gaps) traversal.gaps.push({...gap, elapsed:run.elapsed[i]+gap.elapsed});
      for (const v of visits) {
        const elapsed=run.elapsed[i]+v.elapsed;
        const previous=traversal.crossings.findLast((x)=>x.piece===v.piece&&x.turn===v.turn);
        if (previous && elapsed-previous.elapsed < 8) continue;
        traversal.crossings.push({...v,elapsed});
      }
    }
  }
  for (const crossing of traversal.crossings) {
    const id=crossing.piece*2+Number(crossing.turn<0);
    if (!passes.has(id)) passes.set(id,[]);
    for (const departure of run.departures) {
      const time=departure+crossing.elapsed;
      if (time>=360&&time<1110) passes.get(id)!.push({time,line:line.number});
    }
  }
  for (const {geometry,elapsed} of traversal.gaps) {
    const key=JSON.stringify(geometry);
    if (!unmapped.has(key)) unmapped.set(key,{geometry,passes:[]});
    for (const departure of run.departures) {
      const time=departure+elapsed;
      if (time>=360&&time<1110) unmapped.get(key)!.passes.push({time,line:line.number});
    }
  }
}

function peakLoad(values: Passage[], start: number, end: number) {
  const times=values.filter(({time})=>time>=start&&time<end).map(({time})=>time).sort((a,b)=>a-b);
  let max=0,left=0;
  for (let right=0; right<times.length; right++) {
    while (times[right]-times[left]>=60-1e-8) left++;
    max=Math.max(max,right-left+1);
  }
  return max;
}

const features: object[] = [];
const loads = pieces.map((piece,i) => {
  const forward=passes.get(i*2)??[], reverse=passes.get(i*2+1)??[];
  const load:TrackLoad = PEAKS.map(([start,end])=>[peakLoad(forward,start,end),peakLoad(reverse,start,end)]) as TrackLoad;
  const names=[...new Set([...forward,...reverse].map(({line})=>line))].sort((a,b)=>a.localeCompare(b,"pl",{numeric:true}));
  return {way:piece.way,load,lines:names};
});
for (let i=0; i<pieces.length; ) {
  const {way,load,lines}=loads[i], key=JSON.stringify(loads[i]), coordinates=[pieces[i].start,pieces[i].end];
  while (++i<pieces.length && JSON.stringify(loads[i])===key) coordinates.push(pieces[i].end);
  features.push({type:"Feature",geometry:{type:"LineString",coordinates},properties:{way,am:load[0],pm:load[1],lines}});
}
const matched = 100*(1-missedMeters/totalMeters);
const maxima = [0,1].map((p)=>Math.max(...loads.map(({load})=>Math.max(...load[p]))));
const hotspots = loads.flatMap(({way,load,lines},i)=>load.flat().some((v)=>v>LIMIT)
  ? [{way,am:load[0],pm:load[1],lines,location:pieces[i].start}] : []);
for (const {geometry,passes} of unmapped.values()) {
  const [am,pm] = PEAKS.map(([start,end])=>[peakLoad(passes,start,end),null]);
  const lines=[...new Set(passes.map(({line})=>line))];
  features.push({type:"Feature",geometry:{type:"LineString",coordinates:geometry},
    properties:{way:null,am,pm,lines}});
}
const summary = {maxima,limit:LIMIT,matched,unmatchedMeters:missedMeters,overLimit:hotspots.length,
  osmTimestamp:osm.osm3s?.timestamp_osm_base ?? null,
  hotspots:[...new Map(hotspots.map((h)=>[JSON.stringify([h.way,h.am,h.pm]),h])).values()]};
await writeFile(outputPath,JSON.stringify({type:"FeatureCollection",features,summary})+"\n");
console.log(JSON.stringify(summary));
