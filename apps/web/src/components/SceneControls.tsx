import { useEffect, useRef, useState } from "react";
import { usePresent } from "@/remote/controller";
import { frame, getScene, useWorkspace } from "@/store/workspace";
import { useLayout } from "@/store/layout";
import { useDisplay } from "@/store/display";
import { Formula, Icon } from "./ui";

/** Keep model identity and camera controls available even with both panels closed. */
export function SceneControls() {
  const lecture = useLayout(s => s.mode === "Lecture");
  const focus = useWorkspace(s => s.focus);
  const display = useDisplay();
  const axes = useRef<HTMLCanvasElement>(null);
  const title = useWorkspace((s) => s.title);
  const summary = useWorkspace((s) => s.summary);
  const flat = useWorkspace((s) => s.flat);
  const lattice = useWorkspace((s) => s.latticeOn);
  const orbital = useWorkspace((s) => s.panel === "orbital");
  const presenting = usePresent((s) => s.phase !== "off" && s.phase !== "offer");
  const [spin, setSpin] = useState(false);

  useEffect(() => {
    const scene = getScene();
    scene?.attachAxes(axes.current);
    return () => scene?.attachAxes(null);
  }, []);

  useEffect(() => {
    const scene = getScene();
    scene?.setTurntable(spin, display.speed);
    return () => scene?.setTurntable(false, 1.6);
  }, [spin, display.speed]);

  useEffect(() => {
    const grid = lecture && !lattice ? display.lectureGrid && !focus : display.grid;
    getScene()?.configure({ ...display, grid });
  }, [display, lecture, lattice, focus]);

  return (
    <>
      {!lecture && !lattice && !orbital && !presenting && summary && summary.atoms > 0 && (
        <div className="identity pointer-events-none absolute">
          <h1>{title ? title.name : <Formula value={summary.formula} charge={summary.charge} />}</h1>
          <div className="num flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="dimension">{flat ? "2D sketch" : "3D model"}</span>
            <span className={title ? "font-semibold text-ink" : "sr-only"} data-testid="formula">
              <Formula value={summary.formula} charge={summary.charge} />
            </span>
            <span>{summary.mw.toFixed(2)} g/mol</span>
          </div>
        </div>
      )}
      <div className="camera-tools" role="group" aria-label="Camera">
        <button className="ctl" title="Zoom in" aria-label="Zoom in" onClick={() => getScene()?.zoomBy(1.2)}><Icon.plus /></button>
        <button className="ctl" title="Zoom out" aria-label="Zoom out" onClick={() => getScene()?.zoomBy(1 / 1.2)}><Icon.minus /></button>
        <button className="ctl" title="Centre the view (0)" aria-label="Centre the view" onClick={frame}><Icon.frame /></button>
        {(!flat || lattice) && (
          <button className="ctl" title={spin ? "Stop rotation" : "Rotate model"} aria-label="Rotate model" aria-pressed={spin} data-on={spin} onClick={() => setSpin(!spin)}>
            {spin ? <Icon.pause /> : <Icon.spin />}
          </button>
        )}
      </div>
      <canvas ref={axes} className={`axes pointer-events-none ${!lattice && !summary?.atoms ? "hidden" : ""}`} aria-label="Model orientation" role="img" width="160" height="160" />
    </>
  );
}
