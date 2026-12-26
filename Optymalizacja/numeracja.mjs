// Keep the recognizable service numbers where the route survived the redesign.
const tramNumbers = {
  "1A":"7A","1B":"7B","2A":"4","2B":"23","3A":"12","3B":"26","4":"3","5":"9",
  "6A":"27","6B":"13","8":"8","9":"24","10A":"20","10B":"28","11":"11","12":"18",
  "13":"10","14":"16","15":"2","16":"22","17":"1","18":"21","19":"15","20":"17",
  N01:"N01",N02:"N02",N03:"N03",
};
const explicitBuses = {
  "194": "94A", "494": "94B", "503": "X03", "164": "64", "304": "X34",
  "513": "X12", "199": "99", "300": "X30", "301": "X31", "307": "X37", "337": "X47",
  "501": "X01", "502": "X02", "511": "X11", "572": "X72", "578": "X78",
};
const unnumberedSource = (number) => parseInt(number, 10);
const expressNumber = (number) => "X" + String(number % 100).padStart(2, "0");
const nightNumber = (number) => "N" + String(number % 100).padStart(2, "0");

export function recognizableNumbers(lines, sourceToDraft) {
  const draftToSource = new Map(Object.entries(sourceToDraft).map(([source, draft]) => [draft, source]));
  const wanted = new Map([["X21", "X21"]]);
  const explicit = new Set(["X21"]);
  const busFamilies = new Map();
  for (const line of lines) {
    const number = line.number, source = draftToSource.get(number);
    if (line.mode === "tram") {
      wanted.set(number, tramNumbers[number]);
      explicit.add(number);
    } else if (source && explicitBuses[source]) {
      wanted.set(number, explicitBuses[source]);
      explicit.add(number);
    } else if (source && number.startsWith("N")) {
      wanted.set(number, nightNumber(unnumberedSource(source)) + (number.match(/[A-Z]$/)?.[0] ?? ""));
    } else if (source && number.startsWith("X")) {
      wanted.set(number, expressNumber(unnumberedSource(source)) + (number.match(/[A-Z]$/)?.[0] ?? ""));
    } else if (source) {
      const family = number.match(/^\d+/)[0];
      const members = busFamilies.get(family) ?? [];
      members.push({ number, source });
      busFamilies.set(family, members);
    }
  }
  for (const [family, members] of busFamilies) {
    const original = Math.min(...members.map(({source}) => unnumberedSource(source)));
    const root = Number(family) < 100 && original >= 130 && original < 200 ? original - 100 : original;
    for (const {number} of members) {
      wanted.set(number, String(root) + (number.match(/[A-Z]$/)?.[0] ?? ""));
    }
  }

  const assigned = new Map(), used = new Set();
  const reserve = (draft, number) => {
    assigned.set(draft, number);
    used.add(number);
  };
  for (const draft of explicit) {
    const number = wanted.get(draft);
    if (!number || used.has(number)) throw new Error(`Powtórzony numer ${number}.`);
    reserve(draft, number);
  }
  // Keep the source number ahead of arbitrary fallback numbers.
  for (const [draft, number] of wanted) {
    if (number && !assigned.has(draft) && !used.has(number)) reserve(draft, number);
  }
  for (const line of lines) {
    const draft = line.number;
    if (assigned.has(draft)) continue;
    const source = draftToSource.get(draft);
    const fallback = [draft, source, ...Array.from({ length: 69 }, (_, i) =>
      draft.startsWith("X") ? "X" + (i + 30) : draft.startsWith("N") ? "N" + (i + 30) : String(i + 130))];
    const number = fallback.find((entry) => entry && !used.has(entry)
      && (draft.startsWith("X") ? /^X/.test(entry) : draft.startsWith("N") ? /^N/.test(entry) : /^\d/.test(entry)));
    if (!number) throw new Error(`Brak numeru dla ${draft}.`);
    reserve(draft, number);
  }
  for (const line of lines) line.number = assigned.get(line.number);
  return Object.fromEntries(Object.entries(sourceToDraft).map(([source, draft]) => [source, assigned.get(draft)]));
}
