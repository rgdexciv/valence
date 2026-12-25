"use client";

import { type DragEvent, useState } from "react";
import type { Armed, Tool } from "@/canvas/scene";
import { FRAGMENTS, QUICK_ELEMENTS, RINGS } from "@/lib/fragments";
import { cpk, swatch } from "@/lib/swatch";
import { newSketch, setArmed, setPanel, setRing, setTool, useWorkspace } from "@/store/workspace";
import { Formula, Icon, Section } from "./ui";

const TOOLS: { id: Tool; label: string; key?: string; icon: () => React.JSX.Element; flat: boolean; model: boolean }[] = [
  { id: "select", label: "Move", key: "V", icon: Icon.select, flat: true, model: true },
  { id: "build", label: "Build", key: "B", icon: Icon.build, flat: true, model: true },
  { id: "ring", label: "Ring", icon: Icon.ring, flat: true, model: false },
  { id: "twist", label: "Twist", key: "T", icon: Icon.twist, flat: false, model: true },
  { id: "arrow", label: "Arrow", key: "A", icon: Icon.arrow, flat: false, model: true },
  { id: "erase", label: "Erase", key: "E", icon: Icon.erase, flat: true, model: true },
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

function Tools({ rail = false }: { rail?: boolean }) {
  const flat = useWorkspace((s) => s.flat);
  const tool = useWorkspace((s) => s.tool);
  return TOOLS.map((t) => {
    const usable = flat ? t.flat : t.model;
    return (
      <button
        key={t.id}
        className="tool"
        data-on={tool === t.id}
        aria-pressed={tool === t.id}
        title={usable ? `${t.label}${t.key ? ` (${t.key})` : ""}` : HINTS[t.id][flat ? 0 : 1]}
        disabled={!usable}
        onClick={() => setTool(t.id)}
        data-testid={rail ? undefined : `tool-${t.id}`}
      >
        <t.icon />
        {t.label}
        {!rail && t.key && <kbd aria-hidden="true">{t.key}</kbd>}
      </button>
    );
  });
}

/** Tablets keep the tools in a rail when the full palette is closed. */
export function ToolRail() {
  const hidden = useWorkspace((s) => s.latticeOn);
  if (hidden) return null;
  return (
    <div role="toolbar" aria-label="Tools" aria-orientation="vertical" className="dock z-10 flex w-[68px] shrink-0 flex-col items-center gap-1 border-r py-2 max-md:hidden xl:hidden">
      <Tools rail />
    </div>
  );
}

export function Dock() {
  const flat = useWorkspace((s) => s.flat);
  const tool = useWorkspace((s) => s.tool);
  const armed = useWorkspace((s) => s.armed);
  const ring = useWorkspace((s) => s.ring);
  const elements = useWorkspace((s) => s.elements);
  const open = useWorkspace((s) => s.dockOpen);
  const focus = useWorkspace((s) => s.focus);
  const latticeOn = useWorkspace((s) => s.latticeOn);
  const [group, setGroup] = useState(0);
  if (latticeOn) return null;

  const quick = [...QUICK_ELEMENTS.map((z) => elements.find((e) => e.z === z)), ...elements.filter((e) => e.custom)].filter((e) => e !== undefined);

  return (
    <aside
      aria-label="Tools, elements and fragments"
      className={`dock palette z-10 flex-col max-xl:absolute max-xl:bottom-0 max-xl:z-30 max-xl:border-t max-md:inset-x-0 max-md:max-h-[62%] md:max-xl:left-[68px] md:max-xl:top-0 md:max-xl:border-t-0 md:w-[288px] md:shrink-0 md:border-r ${open ? "max-xl:flex" : "max-xl:hidden"} ${focus ? "xl:hidden" : "xl:flex"}`}
    >
      <div className="scroll min-h-0 flex-1">
        <section className="px-4 py-4">
          <h2 className="label mb-3 md:max-xl:hidden">Tools</h2>
          <div className="tool-grid md:max-xl:hidden" role="group" aria-label="Editing tools">
            <Tools />
          </div>
          <p className="mt-3 text-[12.5px] leading-[1.5] text-ink-2">{HINTS[tool][flat ? 0 : 1]}</p>
          <button className="ctl ctl-quiet mt-2 w-full sm:hidden" onClick={() => { newSketch(); useWorkspace.setState({ dockOpen: false }); }}>
            <Icon.plus />
            New sketch
          </button>
        </section>

        <Section title="Elements">
          <div className="elements grid grid-cols-6 gap-1">
            {quick.map((e) => {
              const on = armed.kind === "element" && armed.z === e.z && tool === "build";
              return (
                <button
                  key={e.z}
                  className="cell element"
                  style={{ "--element": cpk(e.color), "--symbol": swatch(e.color) } as React.CSSProperties}
                  data-on={on}
                  aria-pressed={on}
                  title={`${e.name}. Click, or drag it onto an atom.`}
                  aria-label={e.name}
                  draggable
                  onDragStart={(ev) => dragStart(ev, { kind: "element", z: e.z })}
                  onClick={() => setArmed({ kind: "element", z: e.z })}
                  data-testid={`el-${e.sym}`}
                >
                  {!e.custom && <span aria-hidden="true">{e.z}</span>}
                  {e.sym}
                </button>
              );
            })}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1">
            <button className="ctl ctl-quiet !px-1 text-[12.5px]" onClick={() => setPanel("table")} data-testid="open-table">
              <Icon.table />All elements
            </button>
            <button className="ctl ctl-quiet !px-1 text-[12.5px]" onClick={() => setPanel("custom")} data-testid="open-custom">
              <Icon.plus />Custom
            </button>
          </div>
        </Section>

        {flat && (
          <Section title="Rings">
            <div className="grid grid-cols-6 gap-1">
              {RINGS.map((r) => {
                const on = tool === "ring" && ring.n === r.n && ring.aromatic === r.aromatic;
                return (
                  <button key={r.name} className="cell h-9" data-on={on} aria-pressed={on} title={r.name} aria-label={r.name} onClick={() => setRing(r.n, r.aromatic)} data-testid={`ring-${r.n}${r.aromatic ? "a" : ""}`}>
                    <RingGlyph n={r.n} aromatic={r.aromatic} />
                  </button>
                );
              })}
            </div>
          </Section>
        )}

        <Section title="Groups">
          <div className="group-tabs mb-2 flex gap-0.5" role="tablist" aria-label="Kind of group">
            {FRAGMENTS.map((g, i) => (
              <button key={g.group} role="tab" aria-selected={group === i} className="ctl !min-h-8 flex-1 !px-1 text-[12.5px]" data-on={group === i} onClick={() => setGroup(i)}>
                {g.group}
              </button>
            ))}
          </div>
          <ul>
            {FRAGMENTS[group].items.map((f) => {
              const on = armed.kind === "fragment" && armed.smiles === f.smiles && tool === "build";
              return (
                <li key={f.name}>
                  <button
                    className="ctl !min-h-8 w-full !justify-between !px-2.5 !text-ink"
                    data-on={on}
                    aria-pressed={on}
                    title={`${f.name}. Click an atom, or drag this onto one.`}
                    draggable
                    onDragStart={(ev) => dragStart(ev, { kind: "fragment", smiles: f.smiles, name: f.name })}
                    onClick={() => setArmed({ kind: "fragment", smiles: f.smiles, name: f.name })}
                    data-testid={`frag-${f.name}`}
                  >
                    <span className="flex items-center gap-2"><span className="grip" aria-hidden="true" />{f.name}</span>
                    <span className="num font-medium text-ink-2">
                      <Formula value={f.formula} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Section>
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
