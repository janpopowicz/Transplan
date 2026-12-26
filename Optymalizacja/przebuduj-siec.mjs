// Apply a design expressed as timetable changes and copies of already timed
// route segments. Every reference points to a segment in the input project.
export function rebuildNetwork(proposal, design) {
  const source = new Map(proposal.lines.map((line) => [line.id, line]));
  const segments = new Map(proposal.lines.map((line) =>
    [line.id, new Map(line.segments.map((segment) => [segment.id, segment]))]));
  const inUse = new Set();
  const lines = design.order.map((id) => {
    if (inUse.has(id)) throw new Error(`Powtórzona linia ${id}.`);
    inUse.add(id);
    const original = source.get(id);
    const edit = design.lines[id];
    if (!original && !edit?.route) throw new Error(`Brak przebiegu nowej linii ${id}.`);
    const line = { ...original, ...edit?.fields };
    if (line.id !== id) throw new Error(`Niezgodny identyfikator linii ${id}.`);
    for (const field of edit?.clear ?? []) delete line[field];
    if (edit?.route) {
      line.segments = edit.route.map(([sourceLine, reference, newId, direction]) => {
        const leg = segments.get(sourceLine)?.get(reference);
        if (!leg || source.get(sourceLine).mode !== line.mode) {
          throw new Error(`Brak odcinka ${reference} na linii ${sourceLine} dla ${id}.`);
        }
        return { ...leg, id: newId, direction };
      });
    }
    return line;
  });
  return { ...proposal, lines };
}
