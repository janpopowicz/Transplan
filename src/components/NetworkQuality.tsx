import { Fragment, useEffect, useRef, useState } from "react";
import { PERIODS, type PeriodId } from "../constants";
import { projectSnapshot, useStore } from "../store";
import type { NetworkQualityResult } from "../lib/networkQuality";
import { evaluateNetworkQuality, type QualityProgress } from "../lib/networkQualityClient";

const km2 = (value: number) => `${value.toLocaleString("pl-PL", { maximumFractionDigits: 1 })} km²`;
const periodLabel = (id: PeriodId) => {
  const period = PERIODS.find((p) => p.id === id)!;
  return `${period.group === "weekday" ? "Dzień roboczy" : "Weekend"} · ${period.label}`;
};

interface Evaluation { result: NetworkQualityResult; walkingStale: boolean; lines: unknown; stops: unknown }

/** Hidden, on-demand network metric: nothing is sent until "Oblicz" is pressed. */
export function NetworkQuality() {
  const lines = useStore((s) => s.lines);
  const stops = useStore((s) => s.stops);
  const [config, setConfig] = useState<{ enabled: boolean; frozen: boolean }>();
  const [live, setLive] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    void fetch("/api/network-quality/config", { signal: abort.signal, cache: "no-store" })
      .then((r) => r.json()).then(setConfig).catch(() => {});
    return () => abort.abort();
  }, []);
  const compare = config?.frozen && !live;
  const [period, setPeriod] = useState<PeriodId>("wd_am");
  const [progress, setProgress] = useState<QualityProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const run = async () => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const state = useStore.getState();
    setRunning(true); setError(""); setProgress(null);
    try {
      const { result, walkingStale } = await evaluateNetworkQuality(projectSnapshot(state, true), period, compare ? "proposal" : "raw", setProgress, abort.signal);
      setEvaluation({ result, walkingStale, lines: state.lines, stops: state.stops });
    } catch (reason) {
      if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : "Ocena sieci nie powiodła się.");
    } finally {
      if (controller.current === abort) { controller.current = null; setRunning(false); setProgress(null); }
    }
  };
  const cancel = () => { controller.current?.abort(); controller.current = null; setRunning(false); setProgress(null); };

  const result = evaluation?.result;
  const outdated = !!evaluation && (evaluation.lines !== lines || evaluation.stops !== stops);
  const index = result?.normalization?.score;
  const headline = !result ? "—" : typeof index === "number" ? index.toLocaleString("pl-PL", { maximumFractionDigits: 1 }) : km2(result.scoreKm2);
  const percent = progress && progress.total ? Math.round(100 * progress.completed / progress.total) : 0;
  const disconnected = result?.places.filter((p) => p.anchors.some((a) => !a.connected)) ?? [];

  if (!config?.enabled) return null;
  return <details className="toolbar-menu network-quality">
    <summary title="Ocena dostępności sieci z ważnych miejsc (liczona na żądanie)">
      <span>Ocena sieci{outdated ? " · nieaktualna" : ""}</span>
      <strong className={outdated ? "outdated" : undefined}>{running ? `${percent}%` : headline}</strong>
    </summary>
    <div className="toolbar-popover quality-popover">
      <p className="kicker">Jakość sieci</p>
      <p className="muted">Średnia powierzchnia osiągalna z {result?.places.length ?? "ważnych"} miejsc Krakowa w 15, 30, 45 i 60 min
        (pieszo i komunikacją), ważona znaczeniem miejsc. Każdy osiągnięty skrawek liczy się według gęstości zaludnienia
        (GHSL, siatka 100 m): gęste osiedla ważą więcej niż pola i tereny przemysłowe. Więcej = lepiej.</p>
      <label className="field">Pora
        <select value={period} disabled={running} onChange={(e) => { setPeriod(e.target.value as PeriodId); setEvaluation(null); setError(""); }}>
          {(["weekday", "weekend"] as const).map((group) => <optgroup key={group} label={group === "weekday" ? "Dzień roboczy" : "Weekend"}>
            {PERIODS.filter((p) => p.group === group).map((p) => <option key={p.id} value={p.id}>{p.label} ({p.hours})</option>)}
          </optgroup>)}
        </select>
      </label>
      {config.frozen && <label className="field">Dane piesze
        <select disabled={running} value={live ? "live" : "frozen"} onChange={(e) => {
          setLive(e.target.value === "live"); setEvaluation(null); setError("");
        }}>
          <option value="frozen">Porównanie · OSM 26.11.2026</option>
          <option value="live">Bieżąca sieć piesza</option>
        </select>
      </label>}
      <p className="muted">{compare ? "Baza robocza ma indeks 100, a sam marsz 0." : "Bieżące dane · wynik w km² ważonych ludnością, bez indeksu."} Obliczenie wysyła projekt na serwer.</p>
      <div className="quality-actions">
        <button type="button" className="primary" disabled={running} onClick={() => void run()}>
          {running ? "Liczę…" : result ? "Przelicz" : "Oblicz"}
        </button>
        {running && <button type="button" className="ghost" onClick={cancel}>Przestań śledzić wynik</button>}
      </div>
      {running && <div className="quality-progress" role="status">
        <progress max={progress?.total || 1} value={progress?.completed ?? 0} />
        <small>{progress ? `${progress.completed}/${progress.total} punktów` : "Wysyłam projekt…"}</small>
        <small>Całe miasto liczy się zwykle od pół minuty do półtorej.</small>
      </div>}
      {error && <p className="err" role="alert">{error}</p>}
      {result && <div className="quality-result">
        {outdated && <p className="quality-warning">Sieć zmieniła się od obliczenia — wynik jest nieaktualny.</p>}
        <p className="muted">{periodLabel(result.period)}</p>
        <dl className="cost-breakdown">
          {result.normalization && <>
            <dt>Indeks</dt>
            <dd><strong>{typeof index === "number" ? index.toLocaleString("pl-PL", { maximumFractionDigits: 1 }) : "brak skali"}</strong></dd>
          </>}
          <dt>Wynik</dt><dd>{km2(result.scoreKm2)}</dd>
          {result.thresholdsMinutes.map((minutes, i) => <Fragment key={minutes}><dt>do {minutes} min</dt><dd>{km2(result.weightedAreasKm2[i])}</dd></Fragment>)}
          {result.normalization?.baselineScoreKm2 != null && <>
            <dt>{result.normalization.baselineName} (= 100)</dt><dd>{km2(result.normalization.baselineScoreKm2)}</dd>
          </>}
          {result.normalization?.walkingOnlyScoreKm2 != null && <><dt>Sam marsz (= 0)</dt><dd>{km2(result.normalization.walkingOnlyScoreKm2)}</dd></>}
          <dt>Aktywne linie</dt><dd>{result.activeLines}</dd>
        </dl>
        {result.normalization?.reason === "baseline-has-no-transit-gain" && <p className="muted">W tej porze sieć bazowa osiąga wynik samego marszu, więc indeksu nie da się wyznaczyć.</p>}
        {result.normalization?.reason === "baseline-missing" && <p className="muted">Brak zapisanego odniesienia dla tej pory. Można je wygenerować poleceniem <code>npm run baseline:quality</code>.</p>}
        {result.normalization?.reason === "baseline-catalog-mismatch" && <p className="quality-warning">Zapisane odniesienie wymaga przeliczenia poleceniem <code>npm run baseline:quality</code>, ponieważ zmieniły się dane lub wersja metryki.</p>}
        {result.normalization?.baselineComputedAt && <p className="muted">Odniesienie policzone {new Date(result.normalization.baselineComputedAt).toLocaleDateString("pl-PL")}
          {result.normalization.baselineOsmTimestamp ? ` na danych OSM z ${new Date(result.normalization.baselineOsmTimestamp).toLocaleDateString("pl-PL")}` : ""}.</p>}
        {result.normalization?.baselineDataMatch === false && <p className="quality-warning">Dane piesze OSM lub katalog przystanków różnią się od danych odniesienia. Przelicz odniesienie do ścisłego porównania.</p>}
        {!result.complete && <p className="quality-warning">Nie wszystkie punkty połączono z siecią pieszą ({disconnected.map((p) => p.name).join(", ")}); wnoszą zero.</p>}
        {result.unconnectedStops > 0 && <p className="quality-warning">Przystanki bez dojścia pieszego: {result.unconnectedStops}.</p>}
        {evaluation?.walkingStale && <p className="muted">Dane piesze OSM są odświeżane; wynik policzono na poprzedniej kopii.</p>}
        <details className="quality-places">
          <summary>Miejsca ({result.places.length})</summary>
          <ol>{[...result.places].sort((a, b) => b.scoreKm2 - a.scoreKm2).map((place) => <li key={place.id}>
            <span>{place.name}{place.weight > 1 ? <small> ×{place.weight}</small> : null}</span>
            <span>{km2(place.scoreKm2)}</span>
          </li>)}</ol>
        </details>
      </div>}
    </div>
  </details>;
}
