import { useEffect, useRef, useState } from "react";
import { deleteSharedNetwork, useSharedSession, ensureSharedNetwork, manageSharedAccess } from "../lib/sharedSession";
import { useStore } from "../store";
import { SyncError, type SharedLinks } from "../lib/sharing";

export function ShareDialog({ onClose }: { onClose: () => void }) {
  const [confirmed, setConfirmed] = useState(!!useSharedSession.getState().access);
  const [links, setLinks] = useState<SharedLinks | null>(null);
  const [error, setError] = useState("");
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [managing, setManaging] = useState(false);
  const request = useRef<Promise<SharedLinks> | null>(null);
  const modal = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!confirmed) return;
    let active = true;
    request.current ??= ensureSharedNetwork();
    void request.current.then((result) => { if (active) setLinks(result); }).catch((reason: unknown) => {
      if (!active) return;
      setFull(reason instanceof SyncError && reason.status === 507);
      setError(reason instanceof Error ? reason.message : "Nie udało się udostępnić sieci.");
    });
    return () => { active = false; };
  }, [attempt, confirmed]);

  useEffect(() => {
    const previous = document.activeElement;
    modal.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); onClose(); }
      if (event.key !== "Tab") return;
      const controls = modal.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input");
      if (!controls?.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); if (previous instanceof HTMLElement) previous.focus(); };
  }, [onClose]);

  return <div className="modal-bg" onClick={onClose} role="presentation">
    <div className="modal" ref={modal} role="dialog" aria-modal="true" aria-labelledby="share-title" onClick={(e) => e.stopPropagation()}>
      <h2 id="share-title">Udostępnij sieć</h2>
      <p className="lede">Zachowaj własną kopię na dysku. Plik JSON otworzysz później przez Plik → Importuj, także na innym urządzeniu.</p>
      <button className="primary" onClick={() => useStore.getState().exportJson()}>Pobierz projekt JSON</button>
      <p>Link pozwala śledzić zmiany na żywo. Gdy brakuje miejsca, projekt może zniknąć z serwera po 30 dniach bez odczytu lub zapisu.</p>
      {!confirmed && <>
        <p>Po potwierdzeniu cały projekt trafi na serwer. Każdy z linkiem może go odczytać. Zachowaj prywatny link zarządzania.</p>
        <a href="/informacje.html" target="_blank" rel="noopener">Dane i prywatność</a>
        <div className="modal-actions"><button className="ghost" onClick={() => setConfirmed(true)}>Wyślij projekt i utwórz linki</button></div>
      </>}
      {confirmed && !links && !error && <p role="status">Zapisuję sieć i tworzę linki…</p>}
      {links && ([{ title: "Podgląd na żywo", link: links.read }, { title: "Wspólna edycja", link: links.write }, { title: "Zarządzanie dostępem (zachowaj dla siebie)", link: links.owner }]).filter((item) => item.link).map((item) =>
        <div key={item.title} className="share-link-field"><label>{item.title}
          <input readOnly value={item.link} onFocus={(e) => e.target.select()} onClick={(e) => e.currentTarget.select()} />
          </label>
          <button className="ghost compact" onClick={async (event) => {
            const field = event.currentTarget.parentElement?.querySelector("input");
            try { await navigator.clipboard.writeText(item.link!); setCopied(true); setError(""); }
            catch {
              field?.focus(); field?.select();
              setError("Skopiuj zaznaczony link ręcznie (Ctrl+C / ⌘C).");
            }
          }}>Kopiuj link: {item.title.toLowerCase()}</button>
        </div>)}
      {links?.write && <p className="lede">Link do edycji przekazuj tylko osobom, którym pozwalasz zmieniać sieć.</p>}
      {links?.owner && <div>
        <p className="lede">Link edycji wygasa po 30 dniach. Nowy link natychmiast unieważnia poprzedni. Link zarządzania pozwala ponownie włączyć edycję.</p>
        {(["rotate", "revoke"] as const).map((action) => <button key={action} className="ghost" disabled={managing}
          onClick={async () => {
            setManaging(true); setError(""); setCopied(false);
            try { setLinks(await manageSharedAccess(action)); }
            catch (reason) { setError(reason instanceof Error ? reason.message : "Nie udało się zmienić dostępu."); }
            finally { setManaging(false); }
          }}>{action === "rotate" ? "Utwórz nowy link edycji" : "Unieważnij link edycji"}</button>)}
        <button className="danger-block" disabled={managing} onClick={async () => {
          if (!confirm("Usunąć projekt i wszystkie jego wersje z serwera? Linki przestaną działać. Lokalne kopie pozostaną na urządzeniach.")) return;
          setManaging(true);
          try { await deleteSharedNetwork(); }
          catch (reason) { setError(String(reason)); setManaging(false); }
        }}>Usuń projekt z serwera</button>
      </div>}
      {error && <p className="err" role="alert">{error}</p>}
      {copied && <p className="ok" role="status">Link skopiowany.</p>}
      <div className="modal-actions">
        <button className="ghost" onClick={onClose}>Zamknij</button>
        {error && !links && !full && <button className="primary" onClick={() => {
          request.current = null; setError(""); setAttempt((n) => n + 1);
        }}>Spróbuj ponownie</button>}
      </div>
    </div>
  </div>;
}
