import { Vector3 } from "three";

type Point = { x: number; y: number; visible: boolean };
type Project = (v: Vector3) => Point;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
const xy = (p: Point) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

/** Sample the arc in model space before projection. A dihedral is viewed
 * about the central bond, with the two outer bonds projected normal to it. */
function angleArc([a, b, c, d]: Vector3[], project: Project) {
  const origin = d ? b.clone().lerp(c, 0.5) : b;
  const u = a.clone().sub(b);
  const v = d ? d.clone().sub(c) : c.clone().sub(b);
  const axis = d ? c.clone().sub(b) : u.clone().cross(v);
  if (axis.lengthSq() < 1e-12) return null;
  axis.normalize();
  if (d) {
    u.projectOnPlane(axis);
    v.projectOnPlane(axis);
  }
  if (Math.min(u.lengthSq(), v.lengthSq()) < 1e-12) return null;
  const radians = Math.atan2(axis.dot(u.clone().cross(v)), u.dot(v));
  u.setLength(Math.min(0.85, Math.min(u.length(), v.length()) * 0.58));
  const points = Array.from({ length: 33 }, (_, i) =>
    project(u.clone().applyAxisAngle(axis, radians * i / 32).add(origin)));
  if (!points.every(p => p.visible)) return null;
  return { points, origin: project(origin) };
}

/** SVG geometry shares the canvas camera. The numerical result comes from
 * the same calculation as the Analysis readout, never from screen pixels. */
export class Annotation {
  private root = svg("g", { class: "measure-annotation" });
  private arc = svg("path", { class: "measure-arc" });
  private leader = svg("path", { class: "measure-leader" });
  private badge = svg("g", { class: "measure-badge" });
  private plate = svg("rect", { rx: "4" });
  private result = svg("text", { "text-anchor": "middle", class: "measure-result" });
  private names = svg("text", { "text-anchor": "middle", class: "measure-names", y: "33" });

  constructor(overlay: SVGSVGElement) {
    this.badge.append(this.plate, this.result, this.names);
    this.root.append(this.arc, this.leader, this.badge);
    this.hide();
    overlay.appendChild(this.root);
  }

  dispose() { this.root.remove(); }
  hide() { this.root.style.display = "none"; }

  draw(atoms: Vector3[], labels: string[], value: string, project: Project, w: number, h: number) {
    const points = atoms.map(project);
    if (!points.every(p => p.visible) || w < 170 || h < 155) return this.hide();
    const shape = atoms.length > 2 ? angleArc(atoms, project) : null;
    const anchor = shape ? shape.points[16] : project(atoms[0].clone().lerp(atoms[1], 0.5));
    if (anchor.x < 0 || anchor.x > w || anchor.y < 0 || anchor.y > h) return this.hide();
    this.root.style.display = "";
    this.arc.setAttribute("d", shape ? `M${xy(shape.origin)} L${shape.points.map(xy).join(" ")} Z` : "");

    const compact = w < 560 || h < 360;
    const title = ["", "", "Distance", "Angle", "Dihedral"][atoms.length];
    const summary = compact ? value : `${title}  ${value}`;
    const names = labels.join(" – ");
    const width = compact ? 90 : Math.max(148, names.length * 7 + 20, summary.length * 7.5 + 16);
    const height = compact ? 26 : 42;
    const half = width / 2;
    const top = (compact ? 57 : 112) + height / 2;
    const bottom = h - (compact ? 62 : 88) - height / 2;

    // Prefer short leaders, with clearance for the camera controls and atom pins.
    let best = Infinity, x = 0, y = 0;
    const bounds = points.map(p => p.x);
    for (const dir of [-1, 1]) {
      const edge = dir < 0 ? Math.min(...bounds) : Math.max(...bounds);
      for (const dy of [0, -70, 70, -130, 130]) {
        const cy = clamp(anchor.y + dy, top, bottom);
        const right = w - (cy < 218 ? 68 : 12) - half;
        const cx = clamp(edge + dir * (half + (compact ? 20 : 52)), 32 + half, right);
        const dx = cx - anchor.x, dyToLabel = cy - anchor.y;
        const len2 = dx * dx + dyToLabel * dyToLabel;
        let cost = Math.sqrt(len2) + Math.abs(dyToLabel) * 0.25;
        for (const p of points) {
          if (Math.abs(p.x - cx) < half + 18 && Math.abs(p.y - cy) < height / 2 + 18) cost += 500;
          const t = clamp(((p.x - anchor.x) * dx + (p.y - anchor.y) * dyToLabel) / Math.max(1, len2), 0, 1);
          if (Math.hypot(p.x - anchor.x - dx * t, p.y - anchor.y - dyToLabel * t) < 18) cost += 150;
        }
        if (shape) {
          const u = shape.origin.x - anchor.x, v = shape.origin.y - anchor.y;
          // Prefer a leader extending out of the sector instead of through its centre.
          if (u * dx + v * dyToLabel > 0) cost += 100;
        }
        if (cost < best) { best = cost; x = cx; y = cy; }
      }
    }
    this.leader.setAttribute("d", `M${xy(anchor)} L${x},${y}`);
    this.badge.setAttribute("transform", `translate(${x},${y - height / 2})`);
    this.plate.setAttribute("x", String(-half));
    this.plate.setAttribute("width", String(width));
    this.plate.setAttribute("height", String(height));
    this.result.setAttribute("y", compact ? "17" : "18");
    if (this.result.textContent !== summary) this.result.textContent = summary;
    const caption = compact ? "" : names;
    if (this.names.textContent !== caption) this.names.textContent = caption;
  }
}
