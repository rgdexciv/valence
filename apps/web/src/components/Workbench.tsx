"use client";

import { useEffect } from "react";
import { Viewport } from "@/canvas/Viewport";
import { deleteSelection, fold, frame, setPanel, setTool, unfold, useWorkspace } from "@/store/workspace";
import { AtlasDrawer } from "./AtlasDrawer";
import { Dock } from "./Dock";
import { Inspector } from "./Inspector";
import { CustomElementDialog, LabPanel, LatticePanel, OrbitalPanel, Toast } from "./Panels";
import { PeriodicTable } from "./PeriodicTable";
import { SmilesBar } from "./SmilesBar";
import { TopBar } from "./TopBar";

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
    <main className="fixed inset-0 overflow-hidden bg-ground">
      <Viewport />
      <TopBar />
      {lab.task && lab.hasReference && (
        <p className="glass absolute left-1/2 top-[76px] z-10 w-fit max-w-[min(560px,calc(100vw-24px))] -translate-x-1/2 px-3.5 py-2 text-center text-[13px]">
          <span className="font-semibold text-neon">Task. </span>
          {lab.task}
        </p>
      )}
      <Dock />
      <Inspector />
      <LatticePanel />
      <OrbitalPanel />
      <PeriodicTable />
      <AtlasDrawer />
      <LabPanel />
      <CustomElementDialog />
      <SmilesBar />
      <Toast />
    </main>
  );
}
