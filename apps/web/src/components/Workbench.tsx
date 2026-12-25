"use client";

import { useEffect } from "react";
import { Viewport } from "@/canvas/Viewport";
import { deleteSelection, fold, frame, setPanel, setTool, unfold, useWorkspace } from "@/store/workspace";
import { AtlasDrawer } from "./AtlasDrawer";
import { Dock, ToolRail } from "./Dock";
import { Inspector } from "./Inspector";
import { CustomElementDialog, LatticePanel, OrbitalPanel, Toast } from "./Panels";
import { PeriodicTable } from "./PeriodicTable";
import { SmilesBar } from "./SmilesBar";
import { Settings } from "./Settings";
import { useDisplay } from "@/store/display";
import { TopBar } from "./TopBar";
import { SceneControls } from "./SceneControls";
import { ViewBar } from "./ViewBar";
import { PresentBar } from "./present/PresentBar";
import { PresentPanel } from "./present/PresentPanel";
import { startController } from "@/remote/controller";

export default function Workbench() {
  const display = useDisplay();
  const ready = useWorkspace((s) => s.ready);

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
      switch (e.key) {
        case "Delete":
        case "Backspace":
          deleteSelection();
          break;
        case "Escape":
          if (s.panel) setPanel(s.panel);
          else useWorkspace.setState({ dockOpen: false, inspectorOpen: false });
          break;
        case "f":
        case "F":
          if (s.flat) fold();
          else unfold();
          break;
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
    <main data-scale={display.scale} data-axes={display.axes} data-stereo={display.stereo} data-mono={display.monochrome} className="workbench fixed inset-0 grid grid-cols-[minmax(0,1fr)] bg-ground">
      <TopBar />
      <div className="relative flex min-h-0 max-md:flex-col-reverse">
        <ToolRail />
        <Dock />
        <LatticePanel />
        <div className="viewport relative min-w-0 flex-1">
          <Viewport />
          {ready && <SceneControls />}
          <PresentBar />
          <OrbitalPanel />
          <ViewBar />
          <Toast />
        </div>
        <Inspector />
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
