import type { PeriodId } from "../constants";
import type { Proposal } from "./proposal";
import type { NetworkQualityResult } from "./networkQuality";

export type QualityScale = "raw" | "proposal" | "gtfs";
export interface QualityProgress { completed: number; total: number }
interface QualityJob {
  id: string;
  status: "running" | "done" | "failed";
  completedOrigins: number;
  totalOrigins: number;
  walkingStale?: boolean;
  result?: NetworkQualityResult;
  error?: string;
}

const MESSAGES: Record<number, string> = {
  403: "Analizy są wyłączone na tym serwerze.",
  503: "Zestaw porównawczy jest niedostępny lub niezgodny.",
  413: "Projekt jest za duży do oceny.",
  429: "Serwer liczy już inną ocenę albo przekroczono limit zgłoszeń. Spróbuj za chwilę.",
  502: "Serwer nie ma jeszcze sieci pieszej OSM, a Overpass jej teraz nie oddał. Spróbuj później.",
};

async function request(path: string, init: RequestInit, signal: AbortSignal) {
  let response: Response;
  try { response = await fetch(path, { ...init, cache: "no-store", signal }); }
  catch (error) {
    if (signal.aborted) throw error;
    throw new Error("Brak połączenia z serwerem.");
  }
  let body: unknown = null;
  try { body = await response.json(); } catch { /* Error responses may be empty. */ }
  return { response, job: body as QualityJob | null };
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}

/** Starts (or joins) a server-side evaluation and polls until it finishes.
 * Aborting only stops polling; the server job continues and stays cached. */
export async function evaluateNetworkQuality(proposal: Proposal, period: PeriodId, scale: QualityScale,
  onProgress: (progress: QualityProgress) => void, signal: AbortSignal) {
  let { response, job } = await request("/api/network-quality", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proposal, period, scale }),
  }, signal);
  const deadline = Date.now() + 20 * 60_000;
  for (;;) {
    if (response.status === 200 && job?.status === "done" && job.result) return { result: job.result, walkingStale: !!job.walkingStale };
    if (response.status !== 202 || !job || job.status !== "running") {
      throw new Error(job?.status === "failed" && job.error ? job.error
        : response.status === 404 ? "Wynik oceny wygasł na serwerze. Policz ponownie."
          : MESSAGES[response.status] || `Ocena sieci nie powiodła się (HTTP ${response.status}).`);
    }
    onProgress({ completed: job.completedOrigins, total: job.totalOrigins });
    if (Date.now() > deadline) throw new Error("Ocena sieci trwa zbyt długo.");
    const retry = Number(response.headers.get("Retry-After"));
    await wait(Math.min(5, Math.max(1, Number.isFinite(retry) ? retry : 1)) * 1000, signal);
    ({ response, job } = await request(`/api/network-quality/${job.id}`, { method: "GET" }, signal));
  }
}
