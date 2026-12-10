"use client";

import type { ElementInfo } from "@/wasm/engine";
import { setArmed, setPanel, useWorkspace } from "@/store/workspace";
import { swatch } from "@/lib/swatch";
import { Sheet, SheetHeader } from "./ui";

/** Grid position of an element: lanthanides drop to their own row below the table. */
function place(e: ElementInfo): { col: number; row: number } | null {
  if (e.z < 1 || e.custom) return null;
  if (e.z >= 58 && e.z <= 71) return { col: e.z - 58 + 4, row: 8 };
  if (e.group < 1) return null;
  return { col: e.group, row: e.period };
}

export function PeriodicTable() {
  const open = useWorkspace((s) => s.panel === "table");
  const elements = useWorkspace((s) => s.elements);
  const armed = useWorkspace((s) => s.armed);
  const customs = elements.filter((e) => e.custom);

  const pick = (z: number) => {
    setArmed({ kind: "element", z });
    setPanel("table");
  };

  return (
    <Sheet
      open={open}
      from="left"
      label="Periodic table"
      className="float absolute inset-x-3 top-3 z-30 mx-auto flex max-h-[calc(100%-24px)] max-w-[800px] flex-col"
    >
      <SheetHeader title="Periodic table" onClose={() => setPanel("table")} />
      <div className="scroll overflow-x-auto p-3">
        <div className="grid min-w-[716px] gap-[3px]" style={{ gridTemplateColumns: "repeat(18, minmax(0, 1fr))" }}>
          {elements.map((e) => {
            const p = place(e);
            if (!p) return null;
            const on = armed.kind === "element" && armed.z === e.z;
            return (
              <button
                key={e.z}
                className="cell h-[42px] flex-col !gap-[3px] leading-none"
                style={{ gridColumn: p.col, gridRow: p.row, color: e.z === 1 || e.z === 6 ? undefined : swatch(e.color) } as React.CSSProperties}
                data-on={on}
                aria-pressed={on}
                aria-label={`${e.name}, atomic number ${e.z}`}
                title={`${e.name}, ${e.mass} u`}
                onClick={() => pick(e.z)}
                data-testid={`pt-${e.sym}`}
              >
                <span className="num text-[10px] font-medium text-ink-2">{e.z}</span>
                <span className="text-[14px] font-bold">{e.sym}</span>
              </button>
            );
          })}
          <span className="self-center text-right text-[11px] text-ink-3" style={{ gridColumn: "1 / span 3", gridRow: 8 }}>
            Lanthanides
          </span>
          <span style={{ gridColumn: 1, gridRow: 7, height: 6 }} />
        </div>
        {customs.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-line pt-3">
            <span className="label mr-2">Your elements</span>
            {customs.map((e) => (
              <button key={e.z} className="cell h-[42px] w-[42px] text-[14px]" style={{ color: swatch(e.color) }} data-on={armed.kind === "element" && armed.z === e.z} title={e.name} onClick={() => pick(e.z)}>
                {e.sym}
              </button>
            ))}
          </div>
        )}
        <p className="mt-3 text-[12.5px] text-ink-2">Pick an element, then click an atom to attach it or empty space to place it. Hydrogens are added for you; metals take ligands until their geometry is full.</p>
      </div>
    </Sheet>
  );
}
