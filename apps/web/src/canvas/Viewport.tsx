"use client";

import { useEffect, useRef } from "react";
import type { Armed } from "@/canvas/scene";
import { boot, dropOnCanvas, getScene, loadSmiles, useWorkspace } from "@/store/workspace";
import { message } from "@/wasm/engine";

const STARTERS: { name: string; smiles: string }[] = [
  { name: "Cyclohexane", smiles: "C1CCCCC1" },
  { name: "Caffeine", smiles: "Cn1cnc2c1c(=O)n(C)c(=O)n2C" },
  { name: "Cisplatin", smiles: "[NH3][Pt]([NH3])(Cl)Cl" },
];

/**
 * The WebGL canvas plus the two overlays the scene draws into (labels and arrows).
 * On the stage it is display only: no drop target, no hints, and the overlays follow the
 * presenter's settings.
 */
export function Viewport({ stage = false }: { stage?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const tags = useRef<HTMLDivElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const scale = useRef<HTMLDivElement>(null);
  const ready = useWorkspace((s) => s.ready);
  const bootError = useWorkspace((s) => s.bootError);
  const empty = useWorkspace((s) => s.ready && !s.latticeOn && (s.summary?.atoms ?? 0) === 0);
  const showScale = useWorkspace((s) => (stage ? s.stage.scale : true));
  const stereo = useWorkspace((s) => (stage ? s.stage.stereo : true));

  useEffect(() => {
    let dispose: (() => void) | null = null;
    let cancelled = false;
    if (!host.current || !tags.current || !overlay.current) return;
    boot(host.current, tags.current, overlay.current)
      .then((d) => {
        if (cancelled) d();
        else dispose = d;
      })
      .catch((e) => useWorkspace.setState({ bootError: message(e) }));
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  useEffect(() => {
    if (ready) getScene()?.attachScale(scale.current);
  }, [ready]);

  const armedFrom = (e: React.DragEvent): Armed | null => {
    const raw = e.dataTransfer.getData("application/x-valence");
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Armed;
    } catch {
      return null;
    }
  };

  return (
    <div
      className="absolute inset-0"
      onDragOver={(e) => {
        if (stage) return;
        if (e.dataTransfer.types.includes("application/x-valence")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          getScene()?.dragOver(e.clientX, e.clientY);
        }
      }}
      onDrop={(e) => {
        if (stage) return;
        const armed = armedFrom(e);
        if (armed) {
          e.preventDefault();
          dropOnCanvas(e.clientX, e.clientY, armed);
        }
      }}
    >
      <div ref={host} className="absolute inset-0" data-testid="canvas" />
      <svg ref={overlay} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" />
      <div ref={tags} className="pointer-events-none absolute inset-0 overflow-hidden" data-stereo={stereo} aria-hidden="true" />

      <div className={`pointer-events-none absolute ${stage ? "bottom-[calc(var(--u,10px)*2.6)] left-1/2 -translate-x-1/2" : "bottom-6 right-5 max-md:hidden"} ${ready && !empty && showScale ? "" : "invisible"}`}>
        <div ref={scale} className="scale relative" role="img" aria-label="Scale bar" />
      </div>

      {!ready && !bootError && (
        <div className="absolute inset-0 grid place-items-center">
          <p className="text-[13px] text-ink-2">Starting the chemistry kernel…</p>
        </div>
      )}
      {bootError && (
        <div className="absolute inset-0 grid place-items-center p-6">
          <div className="float max-w-md p-5">
            <h1 className="text-[16px] font-semibold">The kernel did not start</h1>
            <p className="mt-1 text-[13px] text-ink-2">Valence runs its chemistry in WebAssembly with WebGL 2. Reload the page; if it still fails, try a current browser.</p>
            <p className="code mt-2 text-[12px] text-alert">{bootError}</p>
          </div>
        </div>
      )}
      {empty && !stage && (
        <div className="pointer-events-none absolute inset-x-0 bottom-10 grid place-items-center px-6">
          {/* the hint never takes clicks from the grid: only its buttons do */}
          <div className="max-w-sm text-center">
            <h1 className="text-[22px] font-bold tracking-[-0.02em]">Draw something flat</h1>
            <p className="mt-1.5 text-[13.5px] leading-snug text-ink-2">Click the grid to place atoms and drag between them to bond. Then fold it and watch the force field find its shape.</p>
            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
              {STARTERS.map((s) => (
                <button key={s.name} className="ctl ctl-quiet pointer-events-auto" onClick={() => loadSmiles(s.smiles, false)}>
                  Start from {s.name.toLowerCase()}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
