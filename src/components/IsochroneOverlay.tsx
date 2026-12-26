import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MapLibre } from "maplibre-gl";
import { PERIODS, type PeriodId } from "../constants";
import type { AccessibilityScenario } from "../lib/pedestrianRouting";
import type { IsochroneResult } from "../lib/isochrones";
import { useIsochroneState } from "../lib/isochroneState";
import type { IsochroneJob, IsochroneReply } from "../lib/isochrones.worker";
import { getIsochroneWorker, nextIsochroneRequestId, resetIsochroneWorker } from "../lib/isochroneClient";
import { useStore } from "../store";

const AREAS = "isochrone-areas";
const FILLS = "isochrone-fills";
const ORIGIN = "isochrone-origin";
const LAYERS = ["isochrone-fill", "isochrone-contours", "isochrone-labels", "isochrone-origin-dot"];
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export function IsochroneOverlay({ map }: { map: MapLibre }) {
  const { origin, period, scenario, setOrigin, setPeriod, setScenario } = useIsochroneState();
  const lines = useStore((s) => s.lines);
  const stops = useStore((s) => s.stops);
  const workerRef = useRef<Worker | null>(null);
  const requestId = useRef(0);
  const [progress, setProgress] = useState("");
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<IsochroneResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    map.addSource(AREAS, { type: "geojson", data: EMPTY });
    map.addSource(FILLS, { type: "geojson", data: EMPTY });
    map.addSource(ORIGIN, { type: "geojson", data: EMPTY });
    const before = map.getLayer("tracks-construction") ? "tracks-construction" : undefined;
    map.addLayer({ id: LAYERS[0], type: "fill", source: FILLS,
      paint: { "fill-color": ["get", "color"], "fill-opacity": 0.23, "fill-antialias": false },
    }, before);
    map.addLayer({ id: LAYERS[1], type: "line", source: AREAS,
      paint: { "line-color": ["get", "color"], "line-width": 2, "line-opacity": 0.95 },
    }, before);
    map.addLayer({ id: LAYERS[2], type: "symbol", source: AREAS,
      layout: { "symbol-placement": "line", "symbol-spacing": 230,
        "text-field": ["concat", ["to-string", ["get", "minutes"]], " min"],
        "text-font": ["Noto Sans Regular"], "text-size": 12,
      },
      paint: { "text-color": "#1a1714", "text-halo-color": "#ffffff", "text-halo-width": 2 },
    });
    map.addLayer({ id: LAYERS[3], type: "circle", source: ORIGIN,
      paint: { "circle-radius": 7, "circle-color": "#1a1714", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 },
    });
    return () => {
      // The parent may already have removed the map during application teardown.
      if (!map.getStyle()) return;
      for (const id of [...LAYERS].reverse()) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of [AREAS, FILLS, ORIGIN]) if (map.getSource(id)) map.removeSource(id);
    };
  }, [map]);

  useEffect(() => {
    try {
      const worker = getIsochroneWorker();
      workerRef.current = worker;
      const onMessage = (event: MessageEvent<IsochroneReply>) => {
        const reply = event.data;
        if (reply.id !== requestId.current) return;
        if (reply.progress) { setProgress(reply.progress); return; }
        setLoading(false);
        if (reply.result) {
          setResult(reply.result);
          (map.getSource(AREAS) as GeoJSONSource | undefined)?.setData(reply.result.contours);
          (map.getSource(FILLS) as GeoJSONSource | undefined)?.setData(reply.result.fills);
        } else setError(reply.error ?? "Nie udało się obliczyć izochron.");
      };
      const onError = () => {
        resetIsochroneWorker();
        setLoading(false);
        setError("Nie udało się obliczyć izochron. Spróbuj ponownie.");
      };
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      return () => {
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        workerRef.current = null;
      };
    } catch {
      setError("Nie udało się uruchomić obliczeń.");
    }
  }, [map, retry]);

  useEffect(() => {
    const data = (id: string, value: GeoJSON.GeoJSON) => (map.getSource(id) as GeoJSONSource | undefined)?.setData(value);
    requestId.current = nextIsochroneRequestId();
    data(AREAS, EMPTY); data(FILLS, EMPTY);
    data(ORIGIN, origin ? { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: origin } } : EMPTY);
    setResult(null);
    setError(null);
    setLoading(Boolean(origin && workerRef.current));
    if (!origin) return;
    if (!workerRef.current) { setError("Nie udało się uruchomić obliczeń."); return; }
    setProgress("Wczytuję sieć pieszą OSM. Pierwsze pobranie może potrwać kilka minut, kolejne obliczenia korzystają z pamięci…");
    const id = requestId.current;
    const timer = window.setTimeout(() => workerRef.current?.postMessage({ id, request: { origin, stops, lines, period, scenario } } satisfies IsochroneJob), 200);
    return () => window.clearTimeout(timer);
  }, [map, origin, period, scenario, lines, stops, retry]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") useStore.getState().setTool("select");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return <section className="isochrone-panel" aria-label="Izochrony dostępności" aria-busy={loading}>
    <header>
      <div><div className="kicker">Dostępność komunikacją</div><h2>Izochrony</h2></div>
      <button className="icon-btn" aria-label="Zamknij izochrony" onClick={() => useStore.getState().setTool("select")}>×</button>
    </header>
    <p>{origin ? "Kliknij inne miejsce na mapie, aby zmienić punkt startowy." : "Kliknij dowolne miejsce na mapie, aby sprawdzić czas dojazdu."}</p>
    <label className="field">Pora dnia
      <select value={period} onChange={(e) => setPeriod(e.target.value as PeriodId)}>
        {(["weekday", "weekend"] as const).map((group) => <optgroup key={group} label={group === "weekday" ? "Dzień roboczy" : "Weekend"}>
          {PERIODS.filter((p) => p.group === group).map((p) => <option key={p.id} value={p.id}>{p.label} · {p.hours}</option>)}
        </optgroup>)}
      </select>
    </label>
    <label className="field">Scenariusz dostępności
      <select value={scenario} onChange={(e) => setScenario(e.target.value as AccessibilityScenario)}>
        <option value="mean">Średni czas dojazdu</option>
        <option value="p90">90. percentyl (P90)</option>
        <option value="best">Najlepszy przypadek</option>
        <option value="worst">Najgorszy przypadek</option>
      </select>
    </label>
    <p className="muted">60 momentów startu co minutę, przez pierwsze 60 minut wybranej pory dnia.
      {scenario === "p90" && " P90: w 90% prób dojazd trwa co najwyżej tyle."}
      {(scenario === "best" || scenario === "worst") && " Skrajny wynik spośród próbek, osobno dla każdego miejsca."}
    </p>
    {result && <ul className="isochrone-legend" aria-label="Legenda czasu dojazdu">
      {result.bands.map((band, index) => <li key={band.minutes}>
        <i style={{ background: band.color }} aria-hidden="true" />
        <span>{index === 0 ? "0" : result.bands[index - 1].minutes}–{band.minutes} min</span>
      </li>)}
    </ul>}
    <div role="status" aria-live="polite">
      {loading && <p className="live">{progress}</p>}
      {result && <p>{result.activeLines === 0 ? "Brak kursujących linii w projekcie o tej porze — pokazuję zasięg pieszy." :
        `Czynne linie: ${result.activeLines} · osiągalne przystanki: ${result.reachableStops}`}</p>}
    </div>
    {result && <p className="muted">Cała osiągalna sieć w obszarze Krakowa i okolic · do {Math.ceil(result.maxMinutes)} min.
      {result.unconnectedStops > 0 && ` Bez połączenia z siecią pieszą: ${result.unconnectedStops} przystanków.`}</p>}
    {error && <><p className="err" role="alert">{error}</p>
      <button className="ghost compact" onClick={() => setRetry((value) => value + 1)}>Spróbuj ponownie</button></>}
    <details className="isochrone-assumptions">
      <summary>Jak liczymy czas?</summary>
      <p>Linie z tego projektu, także ukryte na mapie. Dojście i odejście pieszo: 4,8 km/h.
        Rozkłady generujemy z taktów, przesunięć i czasów przejazdu linii w projekcie.
        Dla każdego momentu startu szukamy najszybszej podróży z konkretnymi odjazdami i przesiadkami.
        Koordynacja automatycznie ustawia przesunięcia, aby przeplatać odjazdy na wspólnym odcinku.
        Wybrany scenariusz podsumowuje czas do każdego miejsca osobno.
        Dojścia, odejścia i przesiadki prowadzą po drogach, chodnikach i przejściach OSM.
        Czas jazdy pochodzi z odcinków linii.</p>
      <p>Punkt startowy łączymy z najbliższą drogą pieszą do 150 m, a przystanki do 80 m.
        Te krótkie łączniki są szacunkowe. Braki w OSM mogą ograniczyć zasięg.
        Takty z wybranej pory obowiązują przez całą symulowaną podróż. Bez opóźnień i zmian pory dnia. Kolory pokazują otoczenie osiągalnych dróg,
        a nie dostępność każdego budynku.{result && ` Dokładność rysunku: około ${Math.round(result.resolutionMeters)} m.`}</p>
    </details>
    {origin && <div className="isochrone-point"><span>Start: {origin[1].toFixed(4)}, {origin[0].toFixed(4)}</span>
      <button className="ghost compact" onClick={() => setOrigin(null)}>Wyczyść</button>
    </div>}
  </section>;
}
