"use client";

import { useEffect, useRef, useState } from "react";
import { Viewport } from "@/canvas/Viewport";
import { PREVIEW, stageFrame, startStage, stopStage, togglePairing, useStage } from "@/remote/stage";
import { applyStage, useWorkspace } from "@/store/workspace";
import { Mark } from "../ui";
import { Overlays } from "./Overlays";
import { Pairing, StageControls } from "./Pairing";
import "./stage.css";

// This window is a stage from the moment its code loads, before the kernel boots: no autosave,
// no local custom elements, a passive canvas. Until a phone connects the molecule turns slowly.
useWorkspace.setState({ role: "stage", stage: PREVIEW });

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else void document.documentElement.requestFullscreen?.().catch(() => {});
}

export default function Stage() {
  const ready = useWorkspace((s) => s.ready);
  const size = useWorkspace((s) => s.stage.size);
  const ground = useWorkspace((s) => s.stage.ground);
  const blank = useWorkspace((s) => s.stage.blank);
  const phase = useStage((s) => s.phase);
  const [active, setActive] = useState(false);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showControls() {
    setActive(true);
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => setActive(false), 3000);
  }

  useEffect(() => {
    if (!ready) return;
    applyStage(useWorkspace.getState().stage);
    startStage();
    window.addEventListener("pagehide", stopStage);
    window.addEventListener("pageshow", startStage);
    return () => {
      window.removeEventListener("pagehide", stopStage);
      window.removeEventListener("pageshow", startStage);
      stopStage();
    };
  }, [ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key.toLowerCase()) {
        case "f":
          toggleFullscreen();
          break;
        case "p":
          togglePairing();
          break;
        case "b": {
          if (!["live", "offline"].includes(useStage.getState().phase)) return;
          const s = useWorkspace.getState().stage;
          applyStage({ ...s, blank: !s.blank });
          break;
        }
        case "0":
          stageFrame();
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (idle.current) clearTimeout(idle.current);
    };
  }, []);

  const presenting = phase === "live" || phase === "offline";
  return (
    <main
      className="stage fixed inset-0 overflow-hidden"
      data-size={size}
      data-ground={ground}
      data-presenting={presenting}
      data-active={active}
      data-blank={presenting && blank}
      onDoubleClick={(e) => {
        if (!(e.target as Element).closest("button, a")) toggleFullscreen();
      }}
      onPointerMove={presenting ? showControls : undefined}
      onPointerDown={presenting ? showControls : undefined}
    >
      <div className="stage-canvas">
        <Viewport stage />
      </div>
      {presenting ? (
        <>
          <Overlays />
          <StageControls fullscreen={toggleFullscreen} />
        </>
      ) : <Pairing fullscreen={toggleFullscreen} />}
      <div className="st-blank" data-on={presenting && blank} aria-hidden="true" data-testid="stage-blank">
        <div className="opacity-25">
          <Mark size={40} />
        </div>
      </div>
    </main>
  );
}
