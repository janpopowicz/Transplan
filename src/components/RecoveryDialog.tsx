import { useEffect, useState } from "react";
import { draftProposal, drafts, removeDraft, useRecovery } from "../lib/recovery";
import { exportProposal } from "../lib/persist";

export function RecoveryDialog({ close }: { close: () => void }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof drafts>>>();
  const [error, setError] = useState("");
  useEffect(() => { void drafts().then(setRows, () => setError("Nie można odczytać IndexedDB.")); }, []);
  const saved = useRecovery((s) => s.saved);
  return <div className="modal-bg"><section className="modal" role="dialog" aria-modal="true" aria-label="Odzyskaj szkic">
    <h2>Odzyskaj szkic</h2>
    <p>Pobierz kopię z tego urządzenia. Aby ją otworzyć, wybierz Plik → Importuj w projekcie lokalnym.</p>
    {saved > 0 && <p>Ostatnia kopia w tej sesji · {new Date(saved).toLocaleString("pl-PL")}</p>}
    {error && <p role="alert">{error}</p>}
    {rows?.length === 0 && <p>Brak kopii.</p>}
    {rows?.map((row) => <div key={row.key}>
      <p>{row.key.startsWith("transplan-sync:") ? "Wspólny projekt " + row.key.slice(15, 23) : "Projekt lokalny"} · {new Date(row.updated).toLocaleString("pl-PL")}</p>
      <button className="ghost" onClick={() => {
        try { exportProposal(draftProposal(row)); } catch { setError("Nie udało się odczytać tej kopii."); }
      }}>Pobierz JSON</button>
      <button className="ghost" onClick={async () => {
        if (!confirm("Usunąć tę kopię z IndexedDB na tym urządzeniu?")) return;
        try { await removeDraft(row.key); setRows(await drafts()); } catch { setError("Nie udało się usunąć kopii."); }
      }}>Usuń kopię</button>
    </div>)}
    <div className="modal-actions"><button className="primary" onClick={close}>Zamknij</button></div>
  </section></div>;
}
