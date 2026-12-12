"use client";

import { frame, newSketch, setLattice, setPanel, useWorkspace } from "@/store/workspace";
import { Icon, Mark } from "./ui";

export function TopBar() {
  const panel = useWorkspace((s) => s.panel);
  const latticeOn = useWorkspace((s) => s.latticeOn);
  const focus = useWorkspace((s) => s.focus);
  const dockOpen = useWorkspace((s) => s.dockOpen);
  const inspectorOpen = useWorkspace((s) => s.inspectorOpen);

  return (
    <header className="dock z-40 flex items-center gap-1 border-b px-2 md:pl-4">
      <div className="flex items-center gap-2.5 max-md:pl-1">
        <Mark />
        <span className="text-[15px] font-bold tracking-[-0.02em] max-sm:hidden">Valence</span>
      </div>

      <div className="ml-auto flex items-center gap-1">
        <button className="ctl" data-on={panel === "atlas"} onClick={() => setPanel("atlas")} aria-label="Atlas" data-testid="open-atlas">
          <Icon.atlas />
          <span className="max-md:hidden">Atlas</span>
        </button>
        <button className="ctl" data-on={latticeOn} onClick={() => (latticeOn ? setLattice(null) : setLattice({}))} aria-label="Lattice" data-testid="open-lattice">
          <Icon.lattice />
          <span className="max-md:hidden">Lattice</span>
        </button>
        <button className="ctl" data-on={panel === "present"} onClick={() => setPanel("present")} aria-label="Present" data-testid="open-present">
          <Icon.screen />
          <span className="max-md:hidden">Present</span>
        </button>
        <span className="mx-1.5 h-5 w-px bg-line-strong max-sm:hidden" />
        <button className="ctl !px-2 max-sm:hidden" onClick={newSketch} aria-label="New sketch" title="New sketch">
          <Icon.plus />
        </button>
        <button className="ctl !px-2 max-sm:hidden" onClick={frame} aria-label="Centre the view" title="Centre the view (0)">
          <Icon.frame />
        </button>
        <button
          className="ctl !px-2 max-xl:hidden"
          data-on={focus}
          aria-pressed={focus}
          aria-label="Hide side panels"
          title="Hide side panels (H)"
          onClick={() => useWorkspace.setState({ focus: !focus })}
          data-testid="focus"
        >
          <Icon.focus />
        </button>
        <button
          className="ctl !px-2 xl:hidden"
          data-on={dockOpen}
          aria-pressed={dockOpen}
          aria-label="Elements and tools"
          onClick={() => useWorkspace.setState({ dockOpen: !dockOpen, inspectorOpen: false })}
        >
          <Icon.dock />
        </button>
        <button
          className="ctl !px-2 xl:hidden"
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
