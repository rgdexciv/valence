"use client";

import type { DragEvent } from "react";
import type { Armed, Tool } from "@/canvas/scene";
import { FRAGMENTS, QUICK_ELEMENTS, RINGS } from "@/lib/fragments";
import { newSketch, setArmed, setPanel, setRing, setTool, useWorkspace } from "@/store/workspace";
import { Icon, Section, swatch } from "./ui";

const TOOLS: { id: Tool; label: string; icon: () => React.JSX.Element; flat: boolean; model: boolean }[] = [
  { id: "select", label: "Move", icon: Icon.select, flat: true, model: true },
  { id: "build", label: "Build", icon: Icon.build, flat: true, model: true },
  { id: "ring", label: "Ring", icon: Icon.ring, flat: true, model: false },
  { id: "twist", label: "Twist", icon: Icon.twist, flat: false, model: true },
  { id: "arrow", label: "Arrow", icon: Icon.arrow, flat: false, model: true },
  { id: "erase", label: "Erase", icon: Icon.erase, flat: true, model: true },
];

const HINTS: Record<Tool, [string, string]> = {
  select: ["Drag an atom to move it. Drag the grid to pan.", "Drag an atom and the rest relaxes around it. Drag empty space to orbit."],
  build: [
    "Click the grid to place an atom. Drag from an atom to bond. Click a bond to raise its order.",
    "Click a hydrogen to replace it, or any atom to attach there. Click empty space to place a new atom.",
  ],
  ring: ["Click the grid for a free ring, an atom to hang one on it, or a bond to fuse one.", "Rings are drawn on the 2D grid."],
  twist: ["Twisting needs the 3D model.", "Drag across a single bond to rotate it. Let go and it drops into the nearest staggered well."],
  arrow: ["Curly arrows need the 3D model.", "Drag from an atom with a lone pair to the atom it attacks. Bonds form and break as the electrons move."],
  erase: ["Click an atom or a bond to remove it.", "Click an atom to delete it, or a bond to lower its order."],
};

function dragStart(e: DragEvent, armed: Armed) {
  e.dataTransfer.setData("application/x-valence", JSON.stringify(armed));
  e.dataTransfer.effectAllowed = "copy";
}

export function Dock() {
  const flat = useWorkspace((s) => s.flat);
  const tool = useWorkspace((s) => s.tool);
  const armed = useWorkspace((s) => s.armed);
  const ring = useWorkspace((s) => s.ring);
  const elements = useWorkspace((s) => s.elements);
  const open = useWorkspace((s) => s.dockOpen);
  const panel = useWorkspace((s) => s.panel);
  const latticeOn = useWorkspace((s) => s.latticeOn);
  if (latticeOn) return null;

  const quick = [...QUICK_ELEMENTS.map((z) => elements.find((e) => e.z === z)), ...elements.filter((e) => e.custom)].filter((e) => e !== undefined);

  return (
    <aside
      aria-label="Tools, elements and fragments"
      style={{ "--d": "60ms" } as React.CSSProperties}
      className={`glass enter absolute z-10 flex-col lg:bottom-[76px] lg:left-3 lg:top-[76px] lg:flex lg:w-[268px] max-lg:inset-x-3 max-lg:bottom-[76px] max-lg:max-h-[56vh] ${open ? "flex" : "hidden"}`}
    >
      <div className="px-3 pb-2 pt-3">
        <div className="grid grid-cols-6 gap-1" role="toolbar" aria-label="Tools">
          {TOOLS.map((t) => {
            const usable = flat ? t.flat : t.model;
            return (
              <button
                key={t.id}
                className="ctl !h-10 !px-0"
                data-on={tool === t.id}
                aria-pressed={tool === t.id}
                aria-label={t.label}
                title={usable ? t.label : `${t.label}: ${HINTS[t.id][flat ? 0 : 1]}`}
                disabled={!usable}
                onClick={() => setTool(t.id)}
                data-testid={`tool-${t.id}`}
              >
                <t.icon />
              </button>
            );
          })}
        </div>
        <p className="mt-2 min-h-[54px] text-[12.5px] leading-[1.4] text-ink-2">
          <span className="font-semibold text-ink">{TOOLS.find((t) => t.id === tool)?.label}. </span>
          {HINTS[tool][flat ? 0 : 1]}
        </p>
        <button className="ctl ctl-quiet mt-1 w-full sm:hidden" onClick={newSketch}>
          <Icon.plus />
          New sketch
        </button>
      </div>

      <div className="scroll min-h-0 flex-1">
        <Section
          title="Elements"
          action={
            <button className="ctl !min-h-7 !px-2 text-[12px]" data-on={panel === "table"} onClick={() => setPanel("table")} data-testid="open-table">
              <Icon.table />
              Periodic table
            </button>
          }
        >
          <div className="grid grid-cols-6 gap-1">
            {quick.map((e) => {
              const on = armed.kind === "element" && armed.z === e.z && tool === "build";
              return (
                <button
                  key={e.z}
                  className="cell h-10 text-[14px]"
                  style={{ "--cell": swatch(e.color) } as React.CSSProperties}
                  data-on={on}
                  aria-pressed={on}
                  title={e.name}
                  aria-label={e.name}
                  draggable
                  onDragStart={(ev) => dragStart(ev, { kind: "element", z: e.z })}
                  onClick={() => setArmed({ kind: "element", z: e.z })}
                  data-testid={`el-${e.sym}`}
                >
                  {e.sym}
                </button>
              );
            })}
          </div>
          <button className="ctl mt-2 w-full !justify-start text-[12.5px]" onClick={() => setPanel("custom")} data-testid="open-custom">
            <Icon.plus />
            Define a custom element
          </button>
        </Section>

        {flat && (
          <Section title="Rings">
            <div className="grid grid-cols-6 gap-1">
              {RINGS.map((r) => {
                const on = tool === "ring" && ring.n === r.n && ring.aromatic === r.aromatic;
                return (
                  <button key={r.name} className="cell h-10" data-on={on} aria-pressed={on} title={r.name} aria-label={r.name} onClick={() => setRing(r.n, r.aromatic)} data-testid={`ring-${r.n}${r.aromatic ? "a" : ""}`}>
                    <RingGlyph n={r.n} aromatic={r.aromatic} />
                  </button>
                );
              })}
            </div>
          </Section>
        )}

        {FRAGMENTS.map((g) => (
          <Section key={g.group} title={g.group}>
            <div className="flex flex-wrap gap-1">
              {g.items.map((f) => {
                const on = armed.kind === "fragment" && armed.smiles === f.smiles && tool === "build";
                return (
                  <button
                    key={g.group + f.name}
                    className="ctl ctl-quiet !min-h-8 !px-2.5 text-[12.5px]"
                    data-on={on}
                    aria-pressed={on}
                    title={`${f.name} (${f.formula}). Click an atom, or drag this onto one.`}
                    draggable
                    onDragStart={(ev) => dragStart(ev, { kind: "fragment", smiles: f.smiles, name: f.name })}
                    onClick={() => setArmed({ kind: "fragment", smiles: f.smiles, name: f.name })}
                    data-testid={`frag-${f.name}`}
                  >
                    {f.name}
                  </button>
                );
              })}
            </div>
          </Section>
        ))}
      </div>
    </aside>
  );
}

function RingGlyph({ n, aromatic }: { n: number; aromatic: boolean }) {
  const pts = Array.from({ length: n }, (_, k) => {
    const a = Math.PI / 2 + (2 * Math.PI * k) / n + (n % 2 === 0 ? Math.PI / n : 0);
    return `${(10 + 7 * Math.cos(a)).toFixed(2)},${(10 - 7 * Math.sin(a)).toFixed(2)}`;
  }).join(" ");
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
      <polygon points={pts} />
      {aromatic && <circle cx="10" cy="10" r="3.4" />}
    </svg>
  );
}
