import { useEffect, useState, type RefObject } from "react";

export type PanelSide = "left" | "right";
const KEY = "transplan-panel-widths-v1";
const MIN = 200, MAX = 640, STEP = 16;
const variable = (side: PanelSide) => side === "left" ? "--left-w" : "--right-w";

function readWidths(): Partial<Record<PanelSide, number>> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return Object.fromEntries((["left", "right"] as const).filter((side) => Number.isFinite(value?.[side])).map((side) => [side, value[side]]));
  } catch { return {}; }
}
function saveWidths(widths: Partial<Record<PanelSide, number>>) {
  try { localStorage.setItem(KEY, JSON.stringify(widths)); } catch { /* per-browser convenience only */ }
}
/** Keep the map at least ~320 px wide whatever the panels ask for. */
function clamp(width: number, workspace: HTMLElement, side: PanelSide, widths: Partial<Record<PanelSide, number>>) {
  const other = side === "left" ? widths.right ?? 340 : widths.left ?? 280;
  return Math.round(Math.max(MIN, Math.min(MAX, workspace.clientWidth - other - 320, width)));
}

/** Saved panel widths as CSS variables on the workspace grid. */
export function usePanelWidths(workspace: RefObject<HTMLElement | null>) {
  const [widths, setWidths] = useState(readWidths);
  useEffect(() => {
    const element = workspace.current;
    if (!element) return;
    for (const side of ["left", "right"] as const) {
      if (widths[side] === undefined) element.style.removeProperty(variable(side));
      else element.style.setProperty(variable(side), `${widths[side]}px`);
    }
  }, [widths, workspace]);
  const update = (side: PanelSide, width: number | undefined) => setWidths((current) => {
    const next = { ...current, [side]: width };
    if (width === undefined) delete next[side];
    saveWidths(next);
    return next;
  });
  return { widths, update };
}

/** Drag handle on the inner edge of a side panel. While dragging only the CSS
 * variable changes (the map follows through its ResizeObserver); React state and
 * storage are updated once on release. Double click restores the default width. */
export function PanelResizer({ side, workspace, widths, onChange }: {
  side: PanelSide; workspace: RefObject<HTMLElement | null>;
  widths: Partial<Record<PanelSide, number>>; onChange: (side: PanelSide, width: number | undefined) => void;
}) {
  const current = () => {
    const element = workspace.current, panel = element?.querySelector<HTMLElement>(side === "left" ? ".sidebar" : ".inspector");
    return panel?.getBoundingClientRect().width ?? widths[side] ?? (side === "left" ? 280 : 340);
  };
  return <div
    className={`panel-resizer ${side}`}
    role="separator"
    aria-orientation="vertical"
    aria-label={side === "left" ? "Szerokość listy linii" : "Szerokość panelu linii"}
    aria-valuemin={MIN}
    aria-valuemax={MAX}
    aria-valuenow={Math.round(widths[side] ?? (side === "left" ? 280 : 340))}
    tabIndex={0}
    title="Przeciągnij, aby zmienić szerokość · dwuklik przywraca domyślną"
    onDoubleClick={() => onChange(side, undefined)}
    onKeyDown={(e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const element = workspace.current;
      if (!element) return;
      e.preventDefault();
      const grow = (e.key === "ArrowRight") === (side === "left");
      onChange(side, clamp(current() + (grow ? STEP : -STEP), element, side, widths));
    }}
    onPointerDown={(e) => {
      const element = workspace.current;
      if (e.button !== 0 || !element) return;
      e.preventDefault();
      const handle = e.currentTarget, rect = element.getBoundingClientRect();
      handle.setPointerCapture(e.pointerId);
      element.classList.add("resizing");
      let width = current();
      const move = (event: PointerEvent) => {
        width = clamp(side === "left" ? event.clientX - rect.left : rect.right - event.clientX, element, side, widths);
        element.style.setProperty(variable(side), `${width}px`);
      };
      const end = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", end);
        handle.removeEventListener("pointercancel", end);
        element.classList.remove("resizing");
        onChange(side, width);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", end);
      handle.addEventListener("pointercancel", end);
    }}
  />;
}
