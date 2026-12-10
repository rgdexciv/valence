"use client";

import { useEffect } from "react";
import { Viewport } from "@/canvas/Viewport";
import { deleteSelection, fold, frame, setPanel, setTool, unfold, useWorkspace } from "@/store/workspace";
import { AtlasDrawer } from "./AtlasDrawer";
import { Dock, ToolRail } from "./Dock";
import { Inspector } from "./Inspector";
import { CustomElementDialog, LabPanel, LatticePanel, OrbitalPanel, Toast } from "./Panels";
import { PeriodicTable } from "./PeriodicTable";
import { SmilesBar } from "./SmilesBar";
import { TopBar } from "./TopBar";
import { ViewBar } from "./ViewBar";

export default function Workbench() {
  const lab = useWorkspace((s) => s.lab);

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
    <main className="fixed inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[48px_minmax(0,1fr)_48px] bg-ground">
      <TopBar />
      <div className="relative flex min-h-0">
        <ToolRail />
        <Dock />
        <LatticePanel />
        <div className="relative min-w-0 flex-1">
          <Viewport />
          {lab.task && lab.hasReference && (
            <p className="float absolute left-1/2 top-4 z-10 w-fit max-w-[min(560px,calc(100%-24px))] -translate-x-1/2 px-4 py-2 text-center">
              <span className="font-bold">Task: </span>
              {lab.task}
            </p>
          )}
          <OrbitalPanel />
          <ViewBar />
          <Toast />
        </div>
        <Inspector />
        <PeriodicTable />
        <AtlasDrawer />
        <LabPanel />
        <CustomElementDialog />
      </div>
      <SmilesBar />
    </main>
  );
}
