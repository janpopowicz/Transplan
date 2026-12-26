import { parseProposal, type Proposal } from "./proposal";

export const NETWORK_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export interface SharedDocument { revision: number; updatedAt: string; proposal: Proposal }
export interface SharedAccess { id: string; writeToken: string | null; ownerToken?: string }
export interface SharedLinks { read: string; write: string; owner?: string }
export class RevisionConflict extends Error {
  constructor(public document: SharedDocument) { super("Sieć została zmieniona przez inną osobę."); }
}
export function networkAccess(search: string, hash = ""): SharedAccess | null {
  const params = new URLSearchParams(search), fragment = new URLSearchParams(hash.replace(/^#/, ""));
  const id = params.get("network"), writeToken = fragment.get("write") ?? params.get("write"), ownerToken = fragment.get("owner");
  if (id === null) return null;
  if (!NETWORK_UUID.test(id) || (writeToken !== null && !NETWORK_UUID.test(writeToken)) || (ownerToken !== null && !NETWORK_UUID.test(ownerToken))
    || ["network", "write"].some((key) => params.getAll(key).length > 1) || ["write", "owner"].some((key) => fragment.getAll(key).length > 1))
    throw new Error("Link do sieci jest nieprawidłowy.");
  return { id: id.toLowerCase(), writeToken, ...(ownerToken ? { ownerToken } : {}) };
}
const sessionKey = (id: string) => `transplan-access:${id}`;
/** A clean read link never silently inherits credentials from an earlier edit session. */
export function browserAccess(): SharedAccess | null {
  if (typeof window === "undefined") return null;
  const access = networkAccess(window.location.search, window.location.hash);
  if (access && !access.writeToken && !access.ownerToken && ["#edit", "#manage"].includes(window.location.hash)) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(sessionKey(access.id)) || "null") as SharedAccess | null;
      if (saved?.id === access.id && (!saved.writeToken || NETWORK_UUID.test(saved.writeToken))
        && (!saved.ownerToken || NETWORK_UUID.test(saved.ownerToken))) return saved;
    } catch { /* No credentials: use read access. */ }
  }
  return access;
}
export function rememberAccess(access: SharedAccess) {
  try { sessionStorage.setItem(sessionKey(access.id), JSON.stringify(access)); } catch { /* Current in-memory session still works. */ }
  if (typeof window !== "undefined" && window.location.href && window.history?.replaceState) {
    const url = new URL(window.location.href);
    url.searchParams.delete("write"); url.hash = access.writeToken ? "edit" : access.ownerToken ? "manage" : "";
    window.history.replaceState(null, "", url.href);
  }
}
export function networkId(search: string): string | null { return networkAccess(search)?.id ?? null; }
export function networkLinks(access: SharedAccess, href: string): SharedLinks {
  const url = new URL(href);
  url.search = ""; url.hash = "";
  url.searchParams.set("network", access.id);
  const read = url.href;
  if (access.writeToken) url.hash = new URLSearchParams({ write: access.writeToken }).toString();
  const write = access.writeToken ? url.href : "";
  url.hash = access.ownerToken ? new URLSearchParams({ owner: access.ownerToken }).toString() : "";
  return { read, write, ...(access.ownerToken ? { owner: url.href } : {}) };
}
function document(value: unknown): SharedDocument {
  const data = value as SharedDocument;
  if (!data || !Number.isSafeInteger(data.revision) || data.revision < 1 || typeof data.updatedAt !== "string")
    throw new Error("Serwer zwrócił nieprawidłowe dane sieci.");
  return { revision: data.revision, updatedAt: data.updatedAt, proposal: parseProposal(data.proposal) };
}
export class SyncError extends Error {
  constructor(message: string, readonly status: number, readonly retryMs: number) { super(message); }
}
async function api(path: string, init?: RequestInit): Promise<unknown> {
  let response: Response;
  try { response = await fetch(path, { ...init, cache: "no-store", signal: AbortSignal.timeout(15000) }); }
  catch { throw new Error("Brak połączenia z serwerem. Synchronizacja zostanie ponowiona."); }
  if (!response.ok && response.status !== 409) {
    const messages: Record<number, string> = {
      403: "Brak prawa zapisu. Poproś o nowy link edycji.",
      404: "Nie znaleziono udostępnionej sieci. Sprawdź link.",
      413: "Sieć jest za duża do udostępnienia (maks. 10 MiB).",
      429: "Limit żądań. Synchronizacja wznowi się automatycznie.",
      507: "Na serwerze brakuje miejsca na kolejne projekty lub zmiany. Pobierz plik JSON i kontynuuj lokalnie.",
    };
    const retry = response.headers.get("Retry-After");
    const delay = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry ?? "") - Date.now();
    throw new SyncError(messages[response.status] ?? "Nie udało się zsynchronizować sieci.", response.status,
      Number.isFinite(delay) ? Math.max(0, delay) : 0);
  }
  if (response.status === 204) return null;
  let result: unknown;
  try { result = await response.json(); } catch { throw new Error("Serwer nie obsługuje udostępniania sieci."); }
  if (response.status === 409) throw new RevisionConflict(document(result));
  if (!response.ok) throw new Error("Nie udało się zsynchronizować sieci. Spróbuj ponownie.");
  return result;
}
export async function createNetwork(proposal: Proposal): Promise<{ access: SharedAccess; document: SharedDocument }> {
  const result = await api("/api/networks", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proposal: parseProposal(proposal) }) }) as { id: string; writeToken: string; ownerToken?: string };
  if (!result || typeof result.id !== "string" || typeof result.writeToken !== "string"
    || !NETWORK_UUID.test(result.id) || !NETWORK_UUID.test(result.writeToken)
    || (result.ownerToken !== undefined && !NETWORK_UUID.test(result.ownerToken))) throw new Error("Serwer zwrócił nieprawidłowy link.");
  return { access: { id: result.id, writeToken: result.writeToken, ...(result.ownerToken ? { ownerToken: result.ownerToken } : {}) }, document: document(result) };
}
export async function deleteNetwork(access: SharedAccess) {
  if (!access.ownerToken) throw new Error("Potrzebny jest link właściciela.");
  await api(`/api/networks/${access.id}/access`, { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${access.ownerToken}` },
    body: JSON.stringify({ action: "delete" }) });
}
export async function changeNetworkAccess(access: SharedAccess, action: "rotate" | "revoke"): Promise<SharedAccess> {
  const token = access.ownerToken ?? access.writeToken;
  if (!token || !NETWORK_UUID.test(access.id) || !NETWORK_UUID.test(token)) throw new Error("Brak uprawnienia do zarządzania linkami.");
  const value = await api(`/api/networks/${access.id}/access`, { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ action }) }) as { writeToken: string | null; ownerToken?: string };
  if (!value || (value.writeToken !== null && (typeof value.writeToken !== "string" || !NETWORK_UUID.test(value.writeToken)))
    || (value.ownerToken !== undefined && !NETWORK_UUID.test(value.ownerToken))) throw new Error("Nieprawidłowa odpowiedź serwera.");
  return { ...access, writeToken: value.writeToken, ...(value.ownerToken ? { ownerToken: value.ownerToken } : {}) };
}
export async function fetchNetwork(id: string): Promise<SharedDocument> {
  if (!NETWORK_UUID.test(id)) throw new Error("Link do sieci jest nieprawidłowy.");
  return document(await api(`/api/networks/${id}`));
}
export async function pollNetwork(id: string, revision: number): Promise<SharedDocument | null> {
  const result = await api(`/api/networks/${id}?revision=${revision}`);
  return result === null ? null : document(result);
}
export async function updateNetwork(access: SharedAccess, revision: number, proposal: Proposal): Promise<SharedDocument> {
  if (!access.writeToken) throw new Error("Ten link pozwala tylko na podgląd.");
  return document(await api(`/api/networks/${access.id}`, { method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${access.writeToken}` },
    body: JSON.stringify({ revision, proposal: parseProposal(proposal) }) }));
}
