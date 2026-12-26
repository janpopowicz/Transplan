import { useEffect, useRef, useState } from "react";
import baselineUrl from "../../Optymalizacja/baseline_roboczy.json?url&no-inline";
import { parseProposal } from "../lib/proposal";
import { useStore } from "../store";

export function BaselineImportDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shared = useStore((state) => state.access === "write");
  const importBaseline = useStore((state) => state.importBaseline);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      request.current?.abort();
      element?.close();
    };
  }, []);

  async function loadBaseline() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]);
      const response = await fetch(baselineUrl, { signal });
      if (!response.ok) throw new Error("Nie udało się pobrać sieci bazowej.");
      const proposal = parseProposal(await response.json());
      if (signal.aborted) throw signal.reason;
      importBaseline(proposal);
      onClose();
    } catch (reason) {
      if (controller.signal.aborted) return;
      setError(reason instanceof Error && (reason.name === "TimeoutError" || reason.name === "AbortError")
        ? "Pobieranie trwa zbyt długo. Spróbuj ponownie."
        : "Nie udało się zaimportować sieci bazowej. Spróbuj ponownie.");
      request.current = null;
      setBusy(false);
    }
  }

  return (
    <dialog
      className="modal baseline-import"
      ref={dialog}
      aria-labelledby="baseline-import-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <h2 id="baseline-import-title">Import sieci bazowej</h2>
      <p className="lede">Wczytasz stałą siatkę połączeń, która w ocenie sieci ma indeks 100 dla danej pory.</p>
      <p className="lede">Import zastąpi cały {shared ? "udostępniony projekt" : "bieżący projekt"}. Przed zmianą pobierze się jego kopia JSON.</p>
      {busy && <p role="status">Pobieram sieć bazową…</p>}
      {error && <p role="alert" className="err">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="ghost" autoFocus onClick={onClose}>Anuluj</button>
        <button type="button" className="primary" disabled={busy} onClick={() => void loadBaseline()}>
          Zastąp projekt i importuj
        </button>
      </div>
    </dialog>
  );
}
