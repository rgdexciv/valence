"use client";

import type { ViewMode } from "@/canvas/scene";
import { fold, frame, newSketch, setLattice, setPanel, setView, unfold, useWorkspace } from "@/store/workspace";
import { Icon, Mark } from "./ui";

const VIEWS: { id: ViewMode; label: string; hint: string }[] = [
  { id: "sticks", label: "Sticks", hint: "Ball and stick" },
  { id: "fill", label: "Filled", hint: "Glass van der Waals spheres over the skeleton" },
  { id: "cloud", label: "Cloud", hint: "Raymarched electron cloud" },
  { id: "surface", label: "Surface", hint: "Raymarched van der Waals surface" },
  { id: "orbital", label: "Orbitals", hint: "Atomic and molecular orbitals" },
];

export function TopBar() {
  const flat = useWorkspace((s) => s.flat);
  const view = useWorkspace((s) => s.view);
  const panel = useWorkspace((s) => s.panel);
  const latticeOn = useWorkspace((s) => s.latticeOn);
  const atoms = useWorkspace((s) => s.summary?.atoms ?? 0);
  const dockOpen = useWorkspace((s) => s.dockOpen);
  const inspectorOpen = useWorkspace((s) => s.inspectorOpen);

  return (
    <header className="glass enter absolute left-3 right-3 top-3 z-20 flex h-[52px] items-center gap-1.5 px-2.5">
      <div className="flex items-center gap-2 pl-1 pr-2">
        <Mark />
        <span className="text-[15px] font-semibold tracking-[-0.01em] max-sm:hidden">Valence</span>
      </div>

      {!latticeOn &&
        (flat ? (
          <button className="ctl ctl-solid" onClick={fold} disabled={atoms === 0} data-testid="fold">
            <Icon.fold />
            <span className="max-sm:hidden">Fold into 3D</span>
            <span className="sm:hidden">Fold</span>
          </button>
        ) : (
          <button className="ctl ctl-quiet" onClick={unfold} data-testid="unfold">
            <Icon.flat />
            <span className="max-sm:hidden">Flatten to 2D</span>
            <span className="sm:hidden">Flatten</span>
          </button>
        ))}
      {latticeOn && (
        <button className="ctl ctl-quiet" onClick={() => setLattice(null)}>
          Back to molecule
        </button>
      )}

      {!flat && !latticeOn && (
        <div className="ml-2 flex items-center gap-0.5 max-lg:hidden" role="group" aria-label="Rendering">
          {VIEWS.map((v) => (
            <button key={v.id} className="ctl" data-on={view === v.id} aria-pressed={view === v.id} title={v.hint} onClick={() => setView(v.id)} data-testid={`view-${v.id}`}>
              {v.label}
            </button>
          ))}
        </div>
      )}

      <div className="ml-auto flex items-center gap-0.5">
        <button className="ctl" data-on={panel === "atlas"} onClick={() => setPanel("atlas")} data-testid="open-atlas">
          <Icon.atlas />
          <span className="max-md:hidden">Atlas</span>
        </button>
        <button className="ctl" data-on={latticeOn} onClick={() => (latticeOn ? setLattice(null) : setLattice({}))} data-testid="open-lattice">
          <Icon.lattice />
          <span className="max-md:hidden">Lattice</span>
        </button>
        <button className="ctl" data-on={panel === "lab"} onClick={() => setPanel("lab")} data-testid="open-lab">
          <Icon.lab />
          <span className="max-md:hidden">Lab</span>
        </button>
        <span className="mx-1 h-5 w-px bg-line max-sm:hidden" />
        <button className="ctl !px-2 max-sm:hidden" onClick={frame} aria-label="Centre the view" title="Centre the view">
          <Icon.frame />
        </button>
        <button className="ctl !px-2 max-sm:hidden" onClick={newSketch} aria-label="New sketch" title="New sketch">
          <Icon.plus />
        </button>
        <button
          className="ctl !px-2 lg:hidden"
          data-on={dockOpen}
          aria-pressed={dockOpen}
          aria-label="Elements and tools"
          onClick={() => useWorkspace.setState({ dockOpen: !dockOpen, inspectorOpen: false })}
        >
          <Icon.dock />
        </button>
        <button
          className="ctl !px-2 lg:hidden"
          data-on={inspectorOpen}
          aria-pressed={inspectorOpen}
          aria-label="Inspector"
          onClick={() => useWorkspace.setState({ inspectorOpen: !inspectorOpen, dockOpen: false })}
        >
          <Icon.panel />
        </button>
      </div>
    </header>
  );
}
