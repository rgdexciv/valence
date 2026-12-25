"use client";

import { newSketch, setLattice, setPanel, useWorkspace } from "@/store/workspace";
import { modes, switchMode, useLayout } from "@/store/layout";
import { Icon, Mark } from "./ui";

export function TopBar() {
  const mode = useLayout(s => s.mode);
  const research = mode === "Research";
  const panel = useWorkspace((s) => s.panel);
  const latticeOn = useWorkspace((s) => s.latticeOn);
  const focus = useWorkspace((s) => s.focus);
  const dockOpen = useWorkspace((s) => s.dockOpen);
  const inspectorOpen = useWorkspace((s) => s.inspectorOpen);

  return (
    <header className="dock mast z-40 flex items-center border-b">
      <div className="brand flex items-center">
        <Mark />
        <span>Valence</span>
      </div>
      <nav aria-label="Workspace" className="flex h-full items-center">
        <div className="modes">
          {modes.map(m => (
            <button key={m} className="ctl" aria-pressed={!latticeOn && m === mode} data-on={!latticeOn && m === mode} onClick={() => switchMode(m)}>{m}</button>
          ))}
        </div>
        <select aria-label="Workspace mode" className="mode-select" value={latticeOn ? "Lattice" : mode} onChange={e => switchMode(modes[e.target.selectedIndex])}>
          {modes.map(m => <option key={m}>{m}</option>)}
          {latticeOn && <option disabled>Lattice</option>}
        </select>
        <button className="ctl" data-on={panel === "atlas"} onClick={() => setPanel("atlas")} aria-label="Atlas" title="Chemical Atlas" data-testid="open-atlas">
          <Icon.atlas />
          <span className="max-md:hidden">Atlas</span>
        </button>
        <button className="ctl" data-on={latticeOn && panel !== "atlas"} onClick={() => {
          if (panel) setPanel(panel);
          setLattice(latticeOn ? null : {});
        }} aria-pressed={latticeOn} aria-label="Lattice" title="Crystal lattice" data-testid="open-lattice">
          <Icon.lattice />
          <span className="max-md:hidden">Lattice</span>
        </button>
      </nav>
      <div className="ml-auto flex items-center gap-1">
        <button className="ctl ctl-quiet max-sm:hidden" onClick={() => { switchMode("Research"); newSketch(); }} aria-label="New sketch" title="New sketch">
          <Icon.plus /><span className="max-lg:hidden">New sketch</span>
        </button>
        <button
          className={research ? "ctl !px-2 max-xl:hidden" : "ctl !px-2"}
          data-on={focus}
          aria-pressed={focus}
          aria-label={mode === "Lecture" && !latticeOn ? "Show slide" : "Hide side panels"}
          title={mode === "Lecture" && !latticeOn ? "Show slide (H)" : "Hide side panels (H)"}
          onClick={() => useWorkspace.setState({ focus: !focus })}
          data-testid="focus"
        >
          <Icon.focus />{mode === "Lecture" && !latticeOn && <span className="max-xl:hidden">Slide</span>}
        </button>
        {research && <button
          disabled={latticeOn}
          className="ctl !px-2 xl:hidden"
          data-on={dockOpen}
          aria-pressed={dockOpen}
          aria-label="Elements and tools"
          title="Elements and tools"
          onClick={() => useWorkspace.setState({ panel: null, dockOpen: !dockOpen, inspectorOpen: false })}
        >
          <Icon.dock />
        </button>}
        {research && <button
          disabled={latticeOn}
          className="ctl !px-2 xl:hidden"
          data-on={inspectorOpen}
          aria-pressed={inspectorOpen}
          aria-label="Inspector"
          title="Inspector"
          onClick={() => useWorkspace.setState({ panel: null, inspectorOpen: !inspectorOpen, dockOpen: false })}
        >
          <Icon.panel />
        </button>}
        <button className="ctl" aria-label="Display settings" aria-expanded={panel === "settings"} title="Display settings" data-on={panel === "settings"} onClick={() => setPanel("settings")}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <path d="M2 7h4m5 0h11M2 17h11m5 0h4" /><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>
          </svg>
          <span className="max-xl:hidden">Display</span>
        </button>
        <button className="ctl ctl-solid md:ml-2" aria-expanded={panel === "present"} onClick={() => setPanel("present")} aria-label="Present" title="Present" data-testid="open-present">
          <Icon.screen />
          <span className="max-md:hidden">Present</span>
        </button>
      </div>
    </header>
  );
}
