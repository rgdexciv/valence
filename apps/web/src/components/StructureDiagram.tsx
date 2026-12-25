import type { ReactNode } from "react";
import { getScene, useWorkspace } from "@/store/workspace";
import { useDisplay } from "@/store/display";

const ink = "#1a1d21";
const colors: Record<number, string> = { 7: "#375991", 8: "#a73931", 16: "#876013", 17: "#287144" };

export function StructureDiagram({ marks = [] }: { marks?: number[] }) {
  const graph = useWorkspace(s => s.structure);
  const selected = useWorkspace(s => s.selection.atom);
  const mono = useDisplay(s => s.monochrome);
  if (!graph?.layout) return <p className="p-4 text-center text-ink-3">{graph ? "No 2D layout available" : "No molecule loaded"}</p>;

  const { layout, atoms, bonds } = graph;
  const points = atoms.map((atom, i) => ({
    x: layout[i * 3] * 40, y: -layout[i * 3 + 1] * 40,
    h: atom.implicitH, hidden: false,
  }));
  const lines: ReactNode[] = [];
  for (let k = 0; k < bonds.length; k += 3) {
    const i = bonds[k], j = bonds[k + 1], order = bonds[k + 2];
    const a = points[i], b = points[j];
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.01) {
      if (atoms[i].z === 1) { a.hidden = true; b.h++; }
      else if (atoms[j].z === 1) { b.hidden = true; a.h++; }
      continue;
    }
    const offsets = order === 4 ? [0, 5] : order === 2 ? [-2.4, 2.4] : order === 3 ? [-4, 0, 4] : [0];
    for (const d of offsets) {
      const x = -d * dy / length, y = d * dx / length;
      lines.push(<line key={`${k}/${d}`} strokeDasharray={order === 4 && d ? "4 4" : undefined} x1={a.x + x} y1={a.y + y} x2={b.x + x} y2={b.y + y} />);
    }
  }
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  const width = Math.max(...xs) - x, height = Math.max(...ys) - y;
  return (
    <svg className="structure" role="group" aria-label="2D structure" viewBox={`${x - 49} ${y - 38} ${width + 98} ${height + 76}`}>
      <g stroke={ink} strokeWidth="1.65" strokeLinecap="round">{lines}</g>
      {points.map((p, i) => {
        if (p.hidden) return null;
        const a = atoms[i];
        const mark = marks.indexOf(i);
        const named = a.z !== 6 || a.charge || a.isotope || !a.degree || !lines.length;
        const select = () => getScene()?.select(i, null);
        const label = `${a.sym}${i + 1}`;
        const h = p.h > 0 ? "H" + (p.h > 1 ? String.fromCodePoint(0x2080 + Math.min(9, p.h)) : "") : "";
        const charge = a.charge ? (Math.abs(a.charge) > 1 ? String(Math.abs(a.charge)) : "") + (a.charge > 0 ? "+" : "−") : "";
        return (
          <g key={i} transform={`translate(${p.x} ${p.y})`} role="button" tabIndex={0} aria-label={`Select ${label}`}
            aria-pressed={selected === i} onClick={select} onKeyDown={e => {
              if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(); }
            }}>
            <title>{label} · {a.name}</title>
            <circle r="11" fill="transparent" />
            {!named && selected === i && <text textAnchor="middle" dy=".35em" fontSize="10" fill={ink}>{a.sym}</text>}
            {named ? (
              <text textAnchor="middle" dy=".34em" fontWeight="600" fontSize={14} fill={mono ? ink : colors[a.z] ?? ink}
                stroke="white" strokeWidth="5" strokeLinejoin="round" paintOrder="stroke">
                {a.isotope || ""}{a.sym}{h}<tspan dy="-5" fontSize={10}>{charge}</tspan>
              </text>
            ) : null}
            {mark >= 0 && <g transform="translate(0 -18)"><circle r="7" fill={ink} /><text textAnchor="middle" dy="3" fontSize="9" fill="white">{mark + 1}</text></g>}
          </g>
        );
      })}
    </svg>
  );
}
