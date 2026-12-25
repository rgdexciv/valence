import { useEffect, useRef } from "react";
import { getScene } from "@/store/workspace";
import { useDisplay } from "@/store/display";

/** Two small drawing buffers, repainted only on a change of scale or viewport size. */
function drawTicks(canvas: HTMLCanvasElement, span: number, pitch: number, length: number, left: boolean) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const depth = 22;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round((left ? depth : span) * ratio);
  canvas.height = Math.round((left ? span : depth) * ratio);
  ctx.scale(ratio, ratio);
  if (left) {
    ctx.translate(0, span);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.font = '500 10px "IBM Plex Mono", monospace';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const steps = Math.ceil(span * 2.5 / pitch);
  for (let i = -steps; i <= steps; i++) {
    const pos = span / 2 + i * pitch / 5;
    const major = i % 5 === 0;
    const height = major ? 7 : 3;
    ctx.fillStyle = major ? "#4a5159" : "#adb4bb";
    ctx.fillRect(Math.round(pos * ratio) / ratio, depth - height, 1, height);
    if (!major || pos < (left ? 12 : 34) || pos > span - (left ? 34 : 12)) continue;
    const value = Number((i / 5 * length).toPrecision(5));
    ctx.fillStyle = i ? "#525962" : "#111317";
    ctx.fillText(String(value).replace("-", "−"), pos, 8);
  }
}

export function Instruments({ rulers, coordinates }: { rulers: boolean; coordinates: boolean }) {
  const top = useRef<HTMLCanvasElement>(null);
  const left = useRef<HTMLCanvasElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const source = useRef<HTMLSpanElement>(null);
  const values = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scene = getScene();
    if (!scene || (!rulers && !coordinates)) return;
    let last = "";
    scene.attachInstruments({
      scale(w, h, pitch, length) {
        if (!top.current || !left.current) return;
        const key = [w, h, pitch.toFixed(3), length, window.devicePixelRatio].join("/");
        if (last === key) return;
        last = key;
        drawTicks(top.current, w, pitch, length, false);
        drawTicks(left.current, h, pitch, length, true);
      },
      point(label, point, x, y) {
        if (cursor.current) {
          cursor.current.hidden = x === undefined || y === undefined;
          if (x !== undefined && y !== undefined) {
            cursor.current.style.setProperty("--pointer-x", x + "px");
            cursor.current.style.setProperty("--pointer-y", y + "px");
          }
        }
        if (!source.current || !values.current) return;
        if (source.current.textContent !== label) source.current.textContent = label;
        const fields = values.current.querySelectorAll("b");
        fields.forEach((el, i) => {
          const text = point ? point.getComponent(i).toFixed(3).replace("-0.000", "0.000") : "—";
          if (el.textContent !== text) el.textContent = text;
        });
      },
    });
    return () => scene.attachInstruments(null);
  }, [rulers, coordinates]);

  return (
    <>
      {rulers && (
        <div className="edge-rulers" role="img" aria-label="Screen distances in ångströms at focus depth">
          <canvas ref={top} /><canvas ref={left} />
          <span>Å</span>
          <div className="ruler-pointer" hidden ref={cursor} />
        </div>
      )}
      {coordinates && (
        <div className="coordinate-strip" role="group" aria-label="Cursor coordinates in ångströms">
          <span ref={source} title="Atom centre when pointing at an atom. Otherwise the point on the camera’s focus plane." />
          <div ref={values}>
            {["X", "Y", "Z"].map(axis => <span key={axis}>{axis} <b data-axis={axis} /></span>)}
          </div>
          <span>Å</span>
          <button aria-pressed={rulers} onClick={() => useDisplay.setState({ rulers: !rulers })} title="Toggle rulers (R)">
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
              <rect x="1" y="6" width="18" height="8" rx="1" /><path d="M5 6v4m3-4v2m4-2v4m3-4v2"/>
            </svg>
            Rulers
          </button>
        </div>
      )}
    </>
  );
}
