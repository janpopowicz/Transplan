import { readFile } from "node:fs/promises";

const [filename] = process.argv.slice(2);
if (!filename) throw new Error("Podaj plik projektu Transplanu.");
const { base, id, writeToken } = JSON.parse(await readFile("/tmp/transplan-optymalizacja-sesja.json", "utf8"));
const proposal = JSON.parse(await readFile(filename, "utf8"));
const url = base + "/api/networks/" + id;
const current = await fetch(url);
if (!current.ok) throw new Error(`Odczyt podglądu: HTTP ${current.status}`);
const { revision } = await current.json();
const response = await fetch(url, {
  method: "PUT",
  headers: { "Content-Type": "application/json", Authorization: "Bearer " + writeToken },
  body: JSON.stringify({ revision, proposal }),
});
if (!response.ok) throw new Error(`Aktualizacja podglądu: HTTP ${response.status} ${await response.text()}`);
const saved = await response.json();
console.log(`Rewizja ${saved.revision}, ${saved.proposal.lines.length} linii: ${base}/?network=${id}`);
