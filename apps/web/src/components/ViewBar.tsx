"use client";

import type { ViewMode } from "@/canvas/scene";
import { fold, setLattice, setView, unfold, useWorkspace } from "@/store/workspace";
import { Icon } from "./ui";

const VIEWS: { id: ViewMode; label: string; hint: string }[] = [
  { id: "sticks", label: "Sticks", hint: "Ball and stick" },
  { id: "fill", label: "Filled", hint: "Van der Waals spheres in glass over the skeleton" },
  { id: "cloud", label: "Cloud", hint: "Electron cloud" },
  { id: "surface", label: "Surface", hint: "Van der Waals surface" },
  { id: "orbital", label: "Orbitals", hint: "Atomic and molecular orbitals" },
];

/** The one control bar under the molecule: fold it, flatten it, or change how it is drawn. */
export function ViewBar() {
  const flat = useWorkspace((s) => s.flat);
  const view = useWorkspace((s) => s.view);
  const latticeOn = useWorkspace((s) => s.latticeOn);
  const atoms = useWorkspace((s) => s.summary?.atoms ?? 0);
  const ready = useWorkspace((s) => s.ready);
  if (!ready) return null;

  let body: React.ReactNode;
  if (latticeOn) {
    body = (
      <button className="ctl max-md:hidden" onClick={() => setLattice(null)}>
        Back to molecule
      </button>
    );
  } else if (flat) {
    if (atoms === 0) return null;
    body = (
      <button key="fold" className="ctl ctl-solid !min-h-10 !px-5 text-[14px]" onClick={fold} title="Fold into 3D (F)" data-testid="fold">
        <Icon.fold />
        Fold into 3D
      </button>
    );
  } else {
    body = (
      <>
        <button className="ctl render-option" onClick={unfold} aria-label="Flatten to 2D" title="Flatten to 2D (F)" data-testid="unfold">
          <Icon.flat />
          <span>Flatten</span>
        </button>
        <span className="mx-1 h-5 w-px shrink-0 bg-line-strong" />
        <div className="rendering flex gap-0.5" role="group" aria-label="Rendering">
          {VIEWS.map((v) => {
            const Glyph = Icon[v.id];
            return (
              <button key={v.id} className="ctl render-option max-sm:text-[12px]" data-on={view === v.id} aria-pressed={view === v.id} title={v.hint} onClick={() => setView(v.id)} data-testid={`view-${v.id}`}>
                <Glyph />{v.label}
              </button>
            );
          })}
        </div>
      </>
    );
  }
  // keyed by mode, so the fold button never morphs into a different control
  return <div key={latticeOn ? "lattice" : flat ? "flat" : "model"} className={`view-bar ${latticeOn ? "lattice-return max-md:hidden" : ""} float enter absolute bottom-4 left-1/2 z-20 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center p-1`}>{body}</div>;
}
