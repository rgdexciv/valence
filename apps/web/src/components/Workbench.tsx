"use client";

import { useEffect, type CSSProperties } from "react";
import { Viewport } from "@/canvas/Viewport";
import { deleteSelection, fold, frame, getScene, setPanel, setTool, unfold, useWorkspace } from "@/store/workspace";
import { AtlasDrawer } from "./AtlasDrawer";
import { Dock, ToolRail } from "./Dock";
import { Instruments } from "./Instruments";
import { Inspector } from "./Inspector";
import { CustomElementDialog, LatticePanel, OrbitalPanel, Toast } from "./Panels";
import { PeriodicTable } from "./PeriodicTable";
import { SmilesBar } from "./SmilesBar";
import { Divider } from "./Divider";
import { AnalysisPane, Coordinates } from "./Analysis";
import { Lecture } from "./Lecture";
import { useLayout } from "@/store/layout";
import { Settings } from "./Settings";
import { useDisplay } from "@/store/display";
import { TopBar } from "./TopBar";
import { SceneControls } from "./SceneControls";
import { ViewBar } from "./ViewBar";
import { PresentBar } from "./present/PresentBar";
import { PresentPanel } from "./present/PresentPanel";
import { startController } from "@/remote/controller";

export default function Workbench() {
  const layout = useLayout();
  const focus = useWorkspace(s => s.focus);
  const lattice = useWorkspace(s => s.latticeOn);
  const mode = lattice ? "Lattice" : layout.mode;
  const research = mode === "Research";
  const analysis = mode === "Analysis" && !focus;
  const lecture = mode === "Lecture";
  const style = {
    "--tools": layout.tools + "px", "--inspector": layout.inspector + "px",
    "--diagram": layout.diagram + "%", "--table": layout.table + "%",
    "--slide": layout.slide + "%", "--type": layout.typeSize / 100,
  } as CSSProperties;
  const display = useDisplay();
  const ready = useWorkspace((s) => s.ready);

  useEffect(() => {
    if (ready) getScene()?.setInspectOnly(!research);
  }, [ready, research]);

  // a phone that scanned a stage's code arrives with #pair=…; a recent session resumes
  useEffect(() => {
    if (ready) startController();
  }, [ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const s = useWorkspace.getState();
      if (useLayout.getState().mode !== "Research" && ["Delete", "Backspace", "b", "e", "t", "a"].includes(e.key)) return;
      switch (e.key) {
        case "Delete":
        case "Backspace":
          deleteSelection();
          break;
        case "Escape":
          // Let the browser dismiss native help before closing the underlying panel.
          if (document.querySelector(":popover-open")) return;
          if (s.panel) setPanel(s.panel);
          else useWorkspace.setState({ dockOpen: false, inspectorOpen: false, focus: false });
          break;
        case "f":
        case "F":
          if (s.flat) fold();
          else unfold();
          break;
        case "r":
        case "R":
        case "c":
        case "C": {
          if (e.repeat || (!s.latticeOn && useLayout.getState().mode === "Lecture")) return;
          const key = e.key.toLowerCase() === "r" ? "rulers" : "coordinates";
          useDisplay.setState({ [key]: !useDisplay.getState()[key] });
          break;
        }
        case "g":
        case "G": {
          if (e.repeat || (s.flat && !s.latticeOn)) return;
          const lecture = useLayout.getState().mode === "Lecture" && !s.latticeOn;
          if (lecture && s.focus) return;
          const key = lecture ? "lectureGrid" : "grid";
          useDisplay.setState({ [key]: !useDisplay.getState()[key] });
          break;
        }
        case "h":
        case "H":
          useWorkspace.setState({ focus: !s.focus });
          break;
        case "0":
          frame();
          break;
        case "v":
          setTool("select");
          break;
        case "b":
          setTool("build");
          break;
        case "t":
          if (!s.flat) setTool("twist");
          break;
        case "a":
          if (!s.flat) setTool("arrow");
          break;
        case "e":
          setTool("erase");
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main style={style} data-mode={mode} data-focus={focus} data-scale={display.scale} data-axes={display.axes} data-stereo={display.stereo} data-mono={display.monochrome} className="workbench fixed inset-0 grid grid-cols-[minmax(0,1fr)] bg-ground">
      <TopBar />
      {lecture && focus && <button className="ctl exit-slide" onClick={() => useWorkspace.setState({ focus: false })}>Exit slide</button>}
      <div className="bench relative flex min-h-0 flex-col">
        <div className="models relative flex min-h-0 flex-1">
          {research && <ToolRail />}
          {research && <Dock />}
          {research && !focus && <Divider pane="tools" />}
          <LatticePanel />
          {analysis && <AnalysisPane />}
          {analysis && <Divider pane="diagram" />}
          {lecture && <Lecture />}
          {lecture && <Divider pane="slide" />}
          <div className="viewport relative min-w-0 flex-1" data-rulers={ready && !lecture && display.rulers} data-coordinates={ready && !lecture && display.coordinates}>
            <div className="model-area">
              <Viewport />
              {ready && <SceneControls />}
              <PresentBar />
              <OrbitalPanel />
              <ViewBar />
              <Toast />
              {ready && !lecture && <Instruments rulers={display.rulers} coordinates={display.coordinates} />}
            </div>
          </div>
          {research && !focus && <Divider pane="inspector" />}
          {research && <Inspector />}
        </div>
        {analysis && <Divider pane="table" />}
        {analysis && <Coordinates />}
        <PeriodicTable />
        <AtlasDrawer />
        <PresentPanel />
        <Settings />
        <CustomElementDialog />
      </div>
      <SmilesBar />
    </main>
  );
}
