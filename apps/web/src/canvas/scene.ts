// The Valence viewport. One WebGL scene, fed by typed-array views over the Rust kernel's
// memory: atom centres, bond sticks and ambient occlusion are instanced attributes whose
// backing store *is* the solver's buffer.

import gsap from "gsap";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Annotation } from "./annotation";
import { Studio } from "@/canvas/studio";
import type { DisplaySettings } from "@/store/display";
import { pigment, swatch } from "@/lib/swatch";
import type { CamPose, LabelMode, StageSettings } from "@/remote/protocol";
import { atomFrag, atomVert, glassFrag, glassVert } from "@/shaders/atoms";
import { bondFrag, bondVert } from "@/shaders/bonds";
import { gridFrag, gridVert, volumeFrag, volumeVert } from "@/shaders/volume";
import { type AtomInfo, type ElementInfo, type Engine, Views, elementTable, message } from "@/wasm/engine";

export type Tool = "select" | "build" | "ring" | "twist" | "arrow" | "erase";
export type ViewMode = "sticks" | "fill" | "cloud" | "surface" | "orbital";
export type Armed = { kind: "element"; z: number } | { kind: "fragment"; smiles: string; name: string };
export interface Selection {
  atom: number | null;
  bond: [number, number] | null;
}
export interface SceneListener {
  topology(): void;
  selection(sel: Selection): void;
  mode(flat: boolean): void;
  settled(): void;
  notice(text: string, kind: "info" | "error"): void;
  twist(state: { a: number; b: number; angle: number } | null): void;
  /** The user moved the camera (only while camera reporting is on). */
  camera?(pose: CamPose): void;
}
interface Tag {
  el: HTMLSpanElement;
  atom?: number;
  bond?: [number, number];
  lift: number;
}
export interface TagDef {
  text: string;
  cls: string;
  kind?: string;
  atom?: number;
  bond?: [number, number];
  lift?: number;
  /** Colour the label as this element. */
  z?: number;
}

const ORGANIC = new Set(["B", "C", "N", "O", "P", "S", "F", "Cl", "Br", "I"]);
const TILT = { polar: 0.7, azimuth: -0.42 };
const TOP = { polar: 0.0015, azimuth: 0 };
const AROMATIC = 4;

// Colour on the canvas is the elements' own, plus one signal
// colour for what the user is touching and the two orbital phases.
const SIGNAL = "#445c73";
const INK = "#1b1e22";
const PHASE_POS = "#4f93ff";
const PHASE_NEG = "#f0525a";

export function fragmentFor(sym: string): string {
  return ORGANIC.has(sym) ? `*${sym}` : `*[${sym}]`;
}

export class ValenceScene {
  readonly engine: Engine;
  readonly views: Views;
  elements: ElementInfo[] = [];
  private table = new Map<number, ElementInfo>();
  private colors = new Map<number, THREE.Color>();

  private renderer: THREE.WebGLRenderer;
  /** Lit, shadow-casting geometry. */
  private scene = new THREE.Scene();
  /** Grid, glass, fields and gizmos, drawn over the finished studio render. */
  private over = new THREE.Scene();
  private studio: Studio;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private dom: HTMLCanvasElement;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private ro: ResizeObserver;
  private raf = 0;
  private dirty = true;
  private reduced = false;

  private shared = {
    uBall: { value: 1 },
    uShowH: { value: 1 },
    uMono: { value: 0 },
    uHReveal: { value: 1 },
    uFlat: { value: 1 },
    uGrow: { value: 1e6 },
    uStick: { value: 0.105 },
    uShell: { value: 1 },
    uOpacity: { value: 1 },
    uAccent: { value: new THREE.Color(SIGNAL) },
    uInk: { value: new THREE.Color(INK) },
  };
  private latticeUniforms = {
    uBall: { value: 1 },
    uShowH: { value: 1 },
    uMono: { value: 0 },
    uHReveal: { value: 1 },
    uFlat: { value: 0 },
    uGrow: { value: 1e6 },
    uAccent: { value: new THREE.Color(SIGNAL) },
    uInk: { value: new THREE.Color(INK) },
  };

  private atoms: THREE.InstancedMesh;
  private glass: THREE.InstancedMesh;
  private glassDepth: THREE.InstancedMesh;
  private sticks: THREE.InstancedMesh;
  private grid: THREE.Mesh;
  private gridMat: THREE.ShaderMaterial;
  private volume: THREE.Mesh;
  private volumeMat: THREE.ShaderMaterial;
  private volumeTex: THREE.Data3DTexture | null = null;
  private volumeData = new Uint16Array(0);
  private hoop: THREE.Mesh;
  private dipoleArrow: THREE.ArrowHelper;
  private ghost: THREE.InstancedMesh;
  private latticeAtoms: THREE.InstancedMesh;
  private latticeLines: THREE.LineSegments;
  private cellBox: THREE.LineSegments;
  private aOffset: THREE.InstancedBufferAttribute | null = null;
  private aAo: THREE.InstancedBufferAttribute | null = null;
  private aState: THREE.InstancedBufferAttribute | null = null;
  private stickBuf: THREE.InstancedInterleavedBuffer | null = null;

  private flat = true;
  private latticeOn = false;
  private unfolding = false;
  private tool: Tool = "build";
  private armed: Armed = { kind: "element", z: 6 };
  private ring = { n: 6, aromatic: false };
  private view: ViewMode = "sticks";
  private showH = true;
  private gridStrength = 0;
  private fieldKind: "density" | "orbital" | null = null;
  private fieldClock = 0;
  private wasBusy = false;
  private busyFrames = 0;

  private selAtom = -1;
  private selBond: [number, number] | null = null;
  private hoverAtom = -1;
  private hoverBond = -1;
  private down: { x: number; y: number; atom: number; bond: number; moved: boolean; id: number } | null = null;
  private dragAtom = -1;
  private dragging = false;
  private dragPlane = new THREE.Plane();
  private twisting: { a: number; b: number; x0: number; y0: number; acc: number; last: number } | null = null;
  private arrowFrom = -1;

  private tagLayer: HTMLElement;
  private overlay: SVGSVGElement;
  private arrowPath: SVGPathElement;
  private rubber: SVGLineElement;
  private defs: SVGDefsElement;
  private tags: Tag[] = [];
  private flatDefs: TagDef[] = [];
  private stereoDefs: TagDef[] = [];
  private readDef: TagDef | null = null;
  private tagsStale = true;

  private trace = new Float32Array(240);
  private traceLen = 0;
  private traceCanvas: HTMLCanvasElement | null = null;
  private instrumentView: {
    scale: (width: number, height: number, pitch: number, length: number) => void;
    point: (source: string, xyz: THREE.Vector3 | null, x?: number, y?: number) => void;
  } | null = null;
  private pointer: { x: number; y: number } | null = null;
  private pointerChanged = false;
  private scaleEl: HTMLElement | null = null;
  private stageCentre = new THREE.Vector3();
  private stageRadius = 1;
  private quality = 2;
  private slow = 0;
  private lastDrawn = -1;
  private lastTime = 0;
  private frameNo = 0;
  private timeline: gsap.core.Timeline | null = null;
  private framing: gsap.core.Tween | null = null;
  /** The user has moved the camera since it was last framed. */
  private touched = false;
  private refit = false;

  // ---- presenting
  /** A stage: nothing on the canvas responds to the pointer. */
  private passive = false;
  private reporting = false;
  private userCam = false;
  private userCamUntil = 0;
  private lastPoseAt = 0;
  private finalPose = false;
  /** Camera pose the stage eases toward (the controller's view). */
  private goal: CamPose | null = null;
  private turntable = false;
  private lastTick = 0;
  private beaconOn = false;
  private beacon: THREE.Mesh;
  private ping: THREE.Mesh;
  /** Curly arrows being replayed, fixed at the geometry before the electrons moved. */
  private flash: { arrows: { from: THREE.Vector3; to: THREE.Vector3; path: SVGPathElement }[]; start: number } | null = null;
  private labelMode: LabelMode = "off";
  private labelDefs: TagDef[] = [];
  private inspectOnly = false;
  private measurement: number[] = [];
  private guide: SVGPolylineElement;
  private annotation: Annotation;
  private measuredValue = "";
  private twin: { a: number; b: number } | null = null;
  /** Screen fractions kept clear when framing (the stage's overlays); null = workbench chrome. */
  private insets: { top: number; bottom: number; side: number } | null = null;

  constructor(
    container: HTMLElement,
    tagLayer: HTMLElement,
    overlay: SVGSVGElement,
    engine: Engine,
    memory: WebAssembly.Memory,
    private listener: SceneListener,
  ) {
    this.engine = engine;
    this.views = new Views(engine, memory);
    this.tagLayer = tagLayer;
    this.overlay = overlay;
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.loadElements();

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.studio = new Studio(this.renderer);
    Object.assign(this.shared, this.studio.uniforms);
    Object.assign(this.latticeUniforms, this.studio.uniforms);
    this.dom = this.renderer.domElement;
    this.dom.style.display = "block";
    this.dom.style.width = "100%";
    this.dom.style.height = "100%";
    this.dom.style.touchAction = "none";
    this.dom.setAttribute("aria-label", "Molecule canvas");
    container.appendChild(this.dom);

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.5, 400);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(0, -0.03, 20);
    this.controls = new OrbitControls(this.camera, this.dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.zoomSpeed = 0.9;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 220;

    const sphere = new THREE.IcosahedronGeometry(1, 10);
    const atomMat = new THREE.ShaderMaterial({ vertexShader: atomVert, fragmentShader: atomFrag, uniforms: this.shared });
    this.atoms = new THREE.InstancedMesh(sphere, atomMat, 1);
    this.atoms.frustumCulled = false;
    this.scene.add(this.atoms);
    this.studio.addCaster(this.atoms);

    const glassMat = new THREE.ShaderMaterial({
      vertexShader: glassVert,
      fragmentShader: glassFrag,
      uniforms: this.shared,
      transparent: true,
      depthWrite: false,
    });
    this.glass = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 12), glassMat, 1);
    this.glass.frustumCulled = false;
    this.glass.visible = false;
    this.glass.renderOrder = 2;
    this.over.add(this.glass);
    // Depth-only pass drawn just before the shells: only the nearest shell surface is then
    // shaded, so overlapping spheres do not add up to white.
    const glassDepthMat = new THREE.ShaderMaterial({
      vertexShader: glassVert,
      fragmentShader: "void main() { gl_FragColor = vec4(0.0); }",
      uniforms: this.shared,
      transparent: true,
      colorWrite: false,
      depthWrite: true,
    });
    this.glassDepth = new THREE.InstancedMesh(this.glass.geometry, glassDepthMat, 1);
    this.glassDepth.frustumCulled = false;
    this.glassDepth.visible = false;
    this.glassDepth.renderOrder = 1;
    this.over.add(this.glassDepth);

    const cyl = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true);
    const bondMat = new THREE.ShaderMaterial({ vertexShader: bondVert, fragmentShader: bondFrag, uniforms: this.shared });
    this.sticks = new THREE.InstancedMesh(cyl, bondMat, 1);
    this.sticks.frustumCulled = false;
    this.scene.add(this.sticks);
    this.studio.addCaster(this.sticks);

    this.gridMat = new THREE.ShaderMaterial({
      vertexShader: gridVert,
      fragmentShader: gridFrag,
      uniforms: {
        uOpacity: { value: 1 },
        uColor: { value: new THREE.Color("#25313a") },
        uCell: { value: 1.5 },
        uCentre: { value: new THREE.Vector2() },
      },
      transparent: true,
      depthWrite: false,
    });
    this.grid = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), this.gridMat);
    this.grid.position.z = -0.02;
    this.grid.renderOrder = -1;
    this.over.add(this.grid);

    this.volumeMat = new THREE.ShaderMaterial({
      vertexShader: volumeVert,
      fragmentShader: volumeFrag,
      uniforms: {
        uVol: { value: null },
        uCam: { value: new THREE.Vector3() },
        uMode: { value: 0 },
        uIso: { value: 0.06 },
        uGain: { value: 1 },
        uDim: { value: 32 },
        uPos: { value: new THREE.Color(PHASE_POS) },
        uNeg: { value: new THREE.Color(PHASE_NEG) },
      },
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      premultipliedAlpha: true,
    });
    this.volume = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.volumeMat);
    this.volume.visible = false;
    this.volume.renderOrder = 5;
    this.over.add(this.volume);

    this.hoop = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.018, 12, 96),
      new THREE.MeshBasicMaterial({ color: SIGNAL, transparent: true, opacity: 0.95, depthTest: false }),
    );
    this.hoop.visible = false;
    this.hoop.renderOrder = 6;
    this.over.add(this.hoop);

    this.dipoleArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1, SIGNAL, 0.35, 0.18);
    this.dipoleArrow.visible = false;
    this.over.add(this.dipoleArrow);

    // the presenter's spotlight: a steady ring and an expanding echo, always facing the room
    const ringMat = () => new THREE.MeshBasicMaterial({ color: SIGNAL, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    this.beacon = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 72), ringMat());
    this.ping = new THREE.Mesh(new THREE.RingGeometry(0.95, 1, 72), ringMat());
    for (const m of [this.beacon, this.ping]) {
      m.visible = false;
      m.renderOrder = 7;
      m.frustumCulled = false;
      this.over.add(m);
    }

    this.ghost = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0x58626d, wireframe: true, transparent: true, opacity: 0.22 }),
      512,
    );
    this.ghost.count = 0;
    this.ghost.frustumCulled = false;
    this.over.add(this.ghost);

    const latMat = new THREE.ShaderMaterial({ vertexShader: atomVert, fragmentShader: atomFrag, uniforms: this.latticeUniforms });
    this.latticeAtoms = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 6), latMat, 1);
    this.latticeAtoms.frustumCulled = false;
    this.latticeAtoms.visible = false;
    this.scene.add(this.latticeAtoms);
    this.studio.addCaster(this.latticeAtoms);
    this.latticeLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x43484d, transparent: true, opacity: 0.2 }),
    );
    this.latticeLines.visible = false;
    this.latticeLines.frustumCulled = false;
    this.over.add(this.latticeLines);
    this.cellBox = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: SIGNAL }));
    this.cellBox.visible = false;
    this.cellBox.frustumCulled = false;
    this.over.add(this.cellBox);

    // overlay primitives for the curly arrow and the bond-drawing rubber band
    const ns = "http://www.w3.org/2000/svg";
    const defs = document.createElementNS(ns, "defs");
    const marker = document.createElementNS(ns, "marker");
    for (const [k, val] of Object.entries({ id: "vl-head", viewBox: "0 0 10 10", refX: "8", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" })) {
      marker.setAttribute(k, val);
    }
    const head = document.createElementNS(ns, "path");
    head.setAttribute("d", "M0 0 L10 5 L0 10 z");
    head.setAttribute("fill", SIGNAL);
    marker.appendChild(head);
    defs.appendChild(marker);
    overlay.appendChild(defs);
    this.defs = defs;
    this.guide = document.createElementNS(ns, "polyline");
    this.guide.setAttribute("class", "measure-guide");
    overlay.appendChild(this.guide);
    this.annotation = new Annotation(overlay);
    this.arrowPath = document.createElementNS(ns, "path");
    this.arrowPath.setAttribute("fill", "none");
    this.arrowPath.setAttribute("stroke", SIGNAL);
    this.arrowPath.setAttribute("stroke-width", "2.5");
    this.arrowPath.setAttribute("stroke-linecap", "round");
    this.arrowPath.setAttribute("marker-end", "url(#vl-head)");
    this.arrowPath.style.display = "none";
    overlay.appendChild(this.arrowPath);
    this.rubber = document.createElementNS(ns, "line");
    this.rubber.setAttribute("stroke", SIGNAL);
    this.rubber.setAttribute("stroke-width", "2");
    this.rubber.setAttribute("stroke-dasharray", "5 5");
    this.rubber.style.display = "none";
    overlay.appendChild(this.rubber);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();

    this.dom.addEventListener("pointerdown", this.onDown);
    this.dom.addEventListener("pointermove", this.onMove);
    this.dom.addEventListener("pointerup", this.onUp);
    this.dom.addEventListener("pointercancel", this.onUp);
    this.dom.addEventListener("pointerleave", this.onLeave);
    this.controls.addEventListener("change", () => (this.dirty = true));
    this.controls.addEventListener("start", () => {
      this.touched = true;
      this.userCam = true;
      this.framing?.kill();
    });
    this.controls.addEventListener("end", () => {
      this.userCam = false;
      // damping carries the camera on for a moment after the finger lifts
      this.userCamUntil = performance.now() + 900;
      this.finalPose = true;
    });

    this.views.refresh();
    this.rebind();
    this.applyMode(true, true);
    this.installTestHook();
    this.raf = requestAnimationFrame(this.tick);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.timeline?.kill();
    this.framing?.kill();
    this.ro.disconnect();
    this.dom.removeEventListener("pointerdown", this.onDown);
    this.dom.removeEventListener("pointermove", this.onMove);
    this.dom.removeEventListener("pointerup", this.onUp);
    this.dom.removeEventListener("pointercancel", this.onUp);
    this.dom.removeEventListener("pointerleave", this.onLeave);
    this.controls.dispose();
    this.volumeTex?.dispose();
    const free = (o: THREE.Object3D) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose?.();
    };
    this.scene.traverse(free);
    this.over.traverse(free);
    this.studio.dispose();
    this.renderer.dispose();
    this.dom.remove();
    this.tags.forEach((t) => t.el.remove());
    this.clearFlash();
    this.arrowPath.remove();
    this.rubber.remove();
    this.defs.remove();
    this.guide.remove();
    this.annotation.dispose();
    delete (window as unknown as Record<string, unknown>).__valence;
  }

  // ------------------------------------------------------------------ element data

  loadElements() {
    this.elements = elementTable();
    this.table.clear();
    this.colors.clear();
    for (const e of this.elements) {
      this.table.set(e.z, e);
      this.colors.set(e.z, new THREE.Color(pigment(e.z, e.color)));
    }
  }

  info(z: number): ElementInfo {
    return this.table.get(z) ?? this.table.get(0)!;
  }

  /** Shader flags that depend only on the element: hydrogen (1) and metal (8). */
  private kind(z: number): number {
    return z === 1 ? 1 : this.info(z).metal ? 8 : 0;
  }

  private ballRadius(z: number): number {
    // textbook ball-and-stick: hydrogens about half the size of everything else
    if (z === 1) return 0.215;
    return Math.min(0.26 + 0.18 * this.info(z).rcov, 0.56);
  }

  // ------------------------------------------------------------------ buffers

  /** Bind fresh zero-copy views as GPU attributes (after a topology change or memory growth). */
  private rebind() {
    const v = this.views;
    const n = v.atoms;
    const color = new Float32Array(n * 3);
    const radius = new Float32Array(n);
    const shell = new Float32Array(n);
    const state = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const z = v.elements[i];
      const c = this.colors.get(z) ?? this.colors.get(0)!;
      color[i * 3] = c.r;
      color[i * 3 + 1] = c.g;
      color[i * 3 + 2] = c.b;
      radius[i] = this.ballRadius(z);
      shell[i] = this.info(z).rvdw;
      state[i] = this.kind(z);
    }
    this.aOffset = new THREE.InstancedBufferAttribute(v.positions, 3);
    this.aOffset.setUsage(THREE.DynamicDrawUsage);
    this.aAo = new THREE.InstancedBufferAttribute(v.occlusion, 1);
    this.aAo.setUsage(THREE.DynamicDrawUsage);
    this.aState = new THREE.InstancedBufferAttribute(state, 1);
    this.aState.setUsage(THREE.DynamicDrawUsage);
    const aColor = new THREE.InstancedBufferAttribute(color, 3);

    for (const mesh of [this.atoms, this.glass]) {
      const g = mesh.geometry;
      g.dispose();
      g.setAttribute("aOffset", this.aOffset);
      g.setAttribute("aColor", aColor);
      g.setAttribute("aState", this.aState);
      mesh.count = n;
    }
    this.atoms.geometry.setAttribute("aRadius", new THREE.InstancedBufferAttribute(radius, 1));
    this.atoms.geometry.setAttribute("aAo", this.aAo);
    this.glass.geometry.setAttribute("aShell", new THREE.InstancedBufferAttribute(shell, 1));
    this.atoms.visible = n > 0 && !this.latticeOn;
    this.glassDepth.count = n;
    this.setGlass(n > 0 && this.view === "fill" && !this.flat && !this.latticeOn);

    const s = v.sticks;
    const ca = new Float32Array(s * 3);
    const cb = new Float32Array(s * 3);
    const width = new Float32Array(s);
    const hide = new Float32Array(s);
    const metal = new Float32Array(s * 2);
    for (let k = 0; k < s; k++) {
      const a = v.stickMeta[k * 4];
      const b = v.stickMeta[k * 4 + 1];
      const flags = v.stickMeta[k * 4 + 3];
      const order = flags >> 8;
      const za = v.elements[a];
      const zb = v.elements[b];
      const A = this.colors.get(za) ?? this.colors.get(0)!;
      const B = this.colors.get(zb) ?? this.colors.get(0)!;
      ca.set([A.r, A.g, A.b], k * 3);
      cb.set([B.r, B.g, B.b], k * 3);
      width[k] = flags & 1 ? 0.5 : order === 1 ? 1 : 0.62;
      hide[k] = za === 1 || zb === 1 ? 1 : 0;
      metal[k * 2] = this.info(za).metal ? 1 : 0;
      metal[k * 2 + 1] = this.info(zb).metal ? 1 : 0;
    }
    const gs = this.sticks.geometry;
    gs.dispose();
    this.stickBuf = new THREE.InstancedInterleavedBuffer(v.stickPos, 6);
    this.stickBuf.setUsage(THREE.DynamicDrawUsage);
    gs.setAttribute("aStart", new THREE.InterleavedBufferAttribute(this.stickBuf, 3, 0));
    gs.setAttribute("aEnd", new THREE.InterleavedBufferAttribute(this.stickBuf, 3, 3));
    gs.setAttribute("aColorA", new THREE.InstancedBufferAttribute(ca, 3));
    gs.setAttribute("aColorB", new THREE.InstancedBufferAttribute(cb, 3));
    gs.setAttribute("aWidth", new THREE.InstancedBufferAttribute(width, 1));
    gs.setAttribute("aHide", new THREE.InstancedBufferAttribute(hide, 1));
    gs.setAttribute("aMetalAB", new THREE.InstancedBufferAttribute(metal, 2));
    this.sticks.count = s;
    this.sticks.visible = s > 0 && !this.latticeOn;

    if (this.selAtom >= n) this.selAtom = -1;
    this.hoverAtom = -1;
    this.hoverBond = -1;
    this.paintState();
    this.buildFlatTags();
    this.syncHydrogens();
    this.buildLabels();
    this.tagsStale = true;
    this.dirty = true;
  }

  /** Re-wrap the WASM views if an engine call moved or resized them. */
  sync() {
    if (this.views.refresh()) this.rebind();
  }

  /** Call after any engine call that edits the molecule. */
  touch(notify = true) {
    const wasFlat = this.flat;
    this.flat = this.engine.is_flat();
    if (this.views.refresh()) this.rebind();
    if (wasFlat !== this.flat) {
      this.applyMode(this.flat, true);
      this.listener.mode(this.flat);
    }
    if (this.fieldKind === "density") this.fieldClock = 0;
    this.busyFrames = 0;
    this.dirty = true;
    if (notify) this.listener.topology();
  }

  private paintState() {
    if (!this.aState) return;
    const st = this.aState.array as Float32Array;
    const v = this.views;
    for (let i = 0; i < v.atoms; i++) {
      let s = this.kind(v.elements[i]);
      if (i === this.selAtom || (this.selBond && (this.selBond[0] === i || this.selBond[1] === i))) s += 2;
      if (i === this.hoverAtom || i === this.arrowFrom) s += 4;
      st[i] = s;
    }
    if (this.hoverBond >= 0 && this.hoverBond * 3 + 1 < v.bonds.length) {
      st[v.bonds[this.hoverBond * 3]] += st[v.bonds[this.hoverBond * 3]] % 8 >= 4 ? 0 : 4;
      st[v.bonds[this.hoverBond * 3 + 1]] += st[v.bonds[this.hoverBond * 3 + 1]] % 8 >= 4 ? 0 : 4;
    }
    this.aState.needsUpdate = true;
    this.dirty = true;
  }

  // ------------------------------------------------------------------ frame loop

  private stepsPerFrame(): number {
    const n = this.views.atoms;
    if (n <= 40) return 10;
    if (n <= 120) return 6;
    if (n <= 300) return 3;
    return 1;
  }

  /**
   * Step quality down when continuous motion cannot hold about 30 frames a second: first the
   * pixel ratio, then ambient occlusion. A still picture never triggers it.
   */
  private pace(now: number) {
    const running = this.lastDrawn === this.frameNo - 1;
    const dt = now - this.lastTime;
    this.lastDrawn = this.frameNo;
    this.lastTime = now;
    if (!running || document.hidden) return;
    this.slow = dt > 33 ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.slow < 40 || this.quality === 0) return;
    this.slow = 0;
    this.quality--;
    if (this.quality === 1 && this.renderer.getPixelRatio() > 1) {
      this.renderer.setPixelRatio(1);
      this.resize();
    } else {
      this.quality = 0;
      this.studio.occlusion = false;
    }
  }

  /** Centre and radius of what is on stage, atoms' own size included. */
  private measure() {
    const src = this.latticeOn ? this.views.lattice().positions : this.views.positions;
    const n = src.length / 3;
    const c = this.stageCentre.set(0, 0, 0);
    for (let i = 0; i < n; i++) {
      c.x += src[i * 3];
      c.y += src[i * 3 + 1];
      c.z += src[i * 3 + 2];
    }
    if (n > 0) c.divideScalar(n);
    let far = 0;
    for (let i = 0; i < n; i++) {
      const dx = src[i * 3] - c.x;
      const dy = src[i * 3 + 1] - c.y;
      const dz = src[i * 3 + 2] - c.z;
      far = Math.max(far, dx * dx + dy * dy + dz * dz);
    }
    this.stageRadius = Math.sqrt(far) + 0.7;
  }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    this.frameNo++;
    const dt = Math.min(Math.max((now - this.lastTick) / 1000, 0), 0.1);
    this.lastTick = now;
    const e = this.engine;
    let moved = false;
    if (!this.flat && !this.latticeOn && !this.unfolding && this.views.atoms > 0) {
      const busy = !e.settled() || this.dragging || this.twisting !== null;
      if (busy) {
        // unhurried while there is something to watch, then as fast as the frame allows
        const t0 = performance.now();
        const hurry = ++this.busyFrames > 90 && !this.dragging && !this.twisting;
        do e.step(this.stepsPerFrame());
        while (hurry && !e.settled() && performance.now() - t0 < 5);
        moved = true;
        this.wasBusy = true;
        this.pushTrace(e.energy());
        if (this.twisting) this.updateTwistRead();
      } else if (this.wasBusy) {
        this.wasBusy = false;
        this.busyFrames = 0;
        this.fieldClock = 0;
        this.listener.settled();
        moved = true;
      } else if (this.refit && !this.timeline?.isActive()) {
        // the relaxed shape is not the one the fold aimed at: settle the framing once, unless
        // the user has taken the camera
        this.refit = false;
        if (!this.touched) this.frame(true);
      }
    }
    if (this.views.refresh()) this.rebind();
    if (moved) {
      if (this.aOffset) this.aOffset.needsUpdate = true;
      if (this.aAo) this.aAo.needsUpdate = true;
      if (this.stickBuf) this.stickBuf.needsUpdate = true;
      this.dirty = true;
    }
    if (this.fieldKind === "density" && !this.flat && this.views.atoms > 0) {
      // refresh the cloud while atoms move (coarse), then once more at rest (fine)
      if (moved && this.frameNo % 4 === 0) this.updateDensity(30);
      else if (!moved && this.fieldClock === 0) {
        this.updateDensity(44);
        this.fieldClock = 1;
      }
    }
    this.controls.autoRotate = this.turntable && (!this.flat || this.latticeOn) && !this.timeline?.isActive();
    this.easeFollow(dt);
    const camMoved = this.controls.update(dt);
    if (this.reporting) this.reportPose(now, camMoved);
    this.animateOverlays(now);
    if (this.dirty) {
      this.dirty = false;
      if (this.volume.visible) {
        const c = this.volumeMat.uniforms.uCam.value as THREE.Vector3;
        c.copy(this.camera.position).sub(this.volume.position).divide(this.volume.scale);
      }
      this.pace(now);
      this.measure();
      this.drawScale();
      this.studio.render(this.scene, this.over, this.camera, this.stageCentre, this.stageRadius, this.latticeOn ? 1 : 1 - this.shared.uFlat.value);
      this.placeTags();
      this.drawAxes();
      this.pointerChanged = true;
    }
    if (this.pointerChanged && this.instrumentView) {
      this.pointerChanged = false;
      this.readPointer();
    }
  };

  private resize() {
    const p = this.dom.parentElement;
    if (!p) return;
    const w = Math.max(p.clientWidth, 2);
    const h = Math.max(p.clientHeight, 2);
    this.renderer.setSize(w, h, false);
    this.studio.resize();
    this.drawTrace();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.overlay.setAttribute("viewBox", `0 0 ${w} ${h}`);
    // a panel opened or closed: keep the molecule framed unless the user has taken the camera
    if (this.lastDrawn >= 0 && !this.touched && !this.timeline?.isActive()) this.frame(false);
    this.dirty = true;
  }

  // ------------------------------------------------------------------ camera

  private setOrbit(polar: number, azimuth: number, radius: number) {
    const t = this.controls.target;
    const sp = Math.sin(polar);
    this.camera.position.set(t.x + radius * sp * Math.sin(azimuth), t.y - radius * sp * Math.cos(azimuth), t.z + radius * Math.cos(polar));
    this.camera.lookAt(t);
  }

  private orbitNow() {
    const d = this.camera.position.clone().sub(this.controls.target);
    const radius = d.length();
    return { polar: Math.acos(THREE.MathUtils.clamp(d.z / radius, -1, 1)), azimuth: Math.atan2(d.x, -d.y), radius };
  }

  /**
   * Target and distance that fit the molecule's actual outline, seen from a given direction,
   * into the stage between the top edge and the control bar.
   */
  private fit(polar: number, azimuth: number): { target: THREE.Vector3; dist: number } {
    const src = this.latticeOn ? this.views.lattice().positions : this.views.positions;
    const n = src.length / 3;
    const dir = new THREE.Vector3(Math.sin(polar) * Math.sin(azimuth), -Math.sin(polar) * Math.cos(azimuth), Math.cos(polar));
    const right = new THREE.Vector3(Math.cos(azimuth), Math.sin(azimuth), 0);
    const up = new THREE.Vector3().crossVectors(dir, right);
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
    const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    const local = (i: number) => {
      p.set(src[i * 3], src[i * 3 + 1], src[i * 3 + 2]);
      return q.set(p.dot(right), p.dot(up), p.dot(dir));
    };
    for (let i = 0; i < n; i++) {
      local(i);
      lo.min(q);
      hi.max(q);
    }
    const c = n > 0 ? lo.clone().add(hi).multiplyScalar(0.5) : new THREE.Vector3();
    const w = Math.max(this.dom.clientWidth, 1);
    const h = Math.max(this.dom.clientHeight, 1);
    const ins = this.insets;
    const above = ins ? ins.top * h : Math.min(94, h * (this.instrumentView ? 0.22 : 0.18));
    // on a phone the orbital panel takes the lower half of the stage
    const below = ins ? ins.bottom * h : this.view === "orbital" && w < 768 ? Math.min(384, h * 0.52) : Math.min(106, h * 0.22);
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const ty = tan * Math.max((h - above - below) / h, 0.3);
    const tx = tan * (w / h) * (ins ? Math.max(1 - 2 * ins.side, 0.5) : Math.max((w - 40) / w, 0.5));
    // room for what is drawn around each nucleus in this view
    const pad = this.flat ? 0.5 : this.view === "sticks" || this.latticeOn ? 0.5 : 1.9;
    let dist = this.flat ? 14 : 7;
    for (let i = 0; i < n; i++) {
      local(i);
      const front = q.z - c.z;
      dist = Math.max(dist, (Math.abs(q.y - c.y) + pad) / ty + front, (Math.abs(q.x - c.x) + pad) / tx + front);
    }
    dist = Math.min(dist, 200);
    c.y -= ((below - above) / 2 / h) * 2 * tan * dist;
    const target = new THREE.Vector3().addScaledVector(right, c.x).addScaledVector(up, c.y).addScaledVector(dir, c.z);
    return { target, dist };
  }

  align(axis: "x" | "y" | "z") {
    if (this.busyAnimating() || (this.flat && !this.latticeOn)) return;
    this.setOrbit(axis === "z" ? 0.0001 : Math.PI / 2, axis === "x" ? Math.PI / 2 : 0, this.orbitNow().radius);
    this.frame(false);
    if (this.reporting) this.listener.camera?.(this.cameraPose());
  }

  private syncHydrogens() {
    // Never hide the whole model or change the drafting graph.
    this.shared.uShowH.value = Number(this.flat || this.showH || !this.views.elements.some(z => z !== 1));
  }

  configure(display: DisplaySettings) {
    this.shared.uBall.value = this.latticeUniforms.uBall.value = display.atoms / 100;
    this.shared.uStick.value = 0.105 * display.bonds / 100;
    this.shared.uMono.value = this.latticeUniforms.uMono.value = Number(display.monochrome);
    this.gridStrength = display.grid ? (display.pattern === "dots" ? -1 : 1) * display.contrast / 100 : 0;
    this.studio.setPaper(1, this.gridStrength);
    if (this.showH !== display.hydrogens) {
      this.showH = display.hydrogens;
      this.syncHydrogens();
      this.buildLabels();
      this.tagsStale = true;
    }
    this.setLabels(display.labels);
    this.dirty = true;
  }

  /** Re-render the current pose at export resolution, without the interface or background guides. */
  async exportPng(longEdge: number) {
    if (this.busyAnimating()) throw new Error("Wait for the model to finish folding.");
    const size = this.renderer.getSize(new THREE.Vector2());
    const ratio = this.renderer.getPixelRatio();
    const scale = longEdge / Math.max(size.x, size.y);
    try {
      this.renderer.setDrawingBufferSize(Math.round(size.x * scale), Math.round(size.y * scale), 1);
      this.studio.resize();
      this.studio.setPaper(1, 0);
      this.studio.render(this.scene, this.over, this.camera, this.stageCentre, this.stageRadius, 1);
      // toBlob snapshots synchronously before the drawing buffer is discarded.
      return new Promise<Blob>((resolve, reject) => {
        this.dom.toBlob(blob => blob ? resolve(blob) : reject(new Error("Image export failed.")));
      });
    } finally {
      this.studio.setPaper(1, this.gridStrength);
      this.renderer.setDrawingBufferSize(size.x, size.y, ratio);
      this.studio.resize();
      this.dirty = true;
    }
  }

  zoomBy(factor: number) {
    if (this.timeline?.isActive()) return;
    this.framing?.kill();
    this.touched = true;
    const { polar, azimuth, radius } = this.orbitNow();
    this.setOrbit(polar, azimuth, THREE.MathUtils.clamp(radius / factor, this.controls.minDistance, this.controls.maxDistance));
    this.controls.update();
    // Button zoom bypasses OrbitControls' pointer events.
    if (this.reporting) this.listener.camera?.(this.cameraPose());
    this.dirty = true;
  }

  /** Centre the camera on the molecule, keeping the viewing direction. */
  frame(animate = true) {
    const o = this.orbitNow();
    const { target, dist } = this.fit(o.polar, o.azimuth);
    const t = this.controls.target;
    this.touched = false;
    this.framing?.kill();
    if (!animate || this.reduced) {
      t.copy(target);
      this.setOrbit(o.polar, o.azimuth, dist);
      this.controls.update();
      this.dirty = true;
      return;
    }
    const from = { x: t.x, y: t.y, z: t.z, r: o.radius };
    this.framing = gsap.to(from, {
      x: target.x,
      y: target.y,
      z: target.z,
      r: dist,
      duration: 0.5,
      ease: "power2.out",
      onUpdate: () => {
        t.set(from.x, from.y, from.z);
        this.setOrbit(o.polar, o.azimuth, from.r);
        this.dirty = true;
      },
    });
  }

  private applyMode(flat: boolean, instant: boolean) {
    this.flat = flat;
    if (flat) {
      // the interface goes back to sticks on the grid, so the next fold must start there too
      this.view = "sticks";
      this.fieldKind = null;
    }
    this.controls.enableRotate = !flat;
    this.controls.mouseButtons = flat
      ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
      : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.controls.touches = flat
      ? { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }
      : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    if (instant) {
      this.timeline?.kill();
      this.shared.uFlat.value = flat ? 1 : 0;
      this.shared.uHReveal.value = 1;
      this.gridMat.uniforms.uOpacity.value = flat ? 1 : 0;
      const a = flat ? TOP : TILT;
      const { target, dist } = this.fit(a.polar, a.azimuth);
      this.controls.target.copy(target);
      this.setOrbit(a.polar, a.azimuth, dist);
      this.controls.update();
    }
    this.setGlass(this.view === "fill" && !flat && !this.latticeOn && this.views.atoms > 0);
    if (flat) this.volume.visible = false;
    this.syncHydrogens();
    this.buildLabels();
    this.tagsStale = true;
    this.dirty = true;
  }

  /**
   * The signature move: the kernel lifts the sketch off the grid and the live solver relaxes
   * it while the camera tilts from top-down to three-quarter view.
   */
  fold() {
    if (!this.engine.is_flat() || this.engine.atom_count() === 0) return;
    this.select(-1, null);
    const from = this.orbitNow();
    this.engine.fold();
    this.touch(false);
    this.applyMode(false, false);
    this.listener.mode(false);
    this.listener.topology();
    this.traceLen = 0;
    const { target, dist } = this.fit(TILT.polar, TILT.azimuth);
    this.touched = false;
    this.refit = true;
    if (this.reduced) {
      this.engine.settle(40000);
      this.applyMode(false, true);
      return;
    }
    this.shared.uHReveal.value = 0;
    const cam = { polar: from.polar, azimuth: from.azimuth, radius: from.radius };
    const t = this.controls.target;
    this.timeline?.kill();
    this.timeline = gsap
      .timeline({ onUpdate: () => (this.dirty = true) })
      .to(cam, {
        polar: TILT.polar,
        azimuth: TILT.azimuth,
        radius: dist,
        duration: 1.35,
        ease: "power3.inOut",
        onUpdate: () => this.setOrbit(cam.polar, cam.azimuth, cam.radius),
      })
      .to(t, { x: target.x, y: target.y, z: target.z, duration: 1.35, ease: "power3.inOut" }, 0)
      .to(this.shared.uFlat, { value: 0, duration: 0.7, ease: "power2.out" }, 0)
      .to(this.shared.uHReveal, { value: 1, duration: 0.8, ease: "power2.out" }, 0.12)
      .to(this.gridMat.uniforms.uOpacity, { value: 0, duration: 0.8, ease: "power2.inOut" }, 0.1);
  }

  /** Flatten the model back onto the drafting grid. */
  unfold() {
    if (this.engine.is_flat() || this.unfolding) return;
    if (!this.engine.unfold_begin()) return;
    this.select(-1, null);
    this.hideField();
    const finish = () => {
      this.engine.unfold_end();
      this.unfolding = false;
      this.touch(false);
      this.applyMode(true, this.reduced);
      this.listener.mode(true);
      this.listener.topology();
    };
    if (this.reduced) {
      finish();
      return;
    }
    this.unfolding = true;
    const from = this.orbitNow();
    const cam = { polar: from.polar, azimuth: from.azimuth, radius: from.radius, t: 0 };
    this.timeline?.kill();
    this.timeline = gsap
      .timeline({ onUpdate: () => (this.dirty = true), onComplete: finish })
      .to(cam, {
        t: 1,
        duration: 0.9,
        ease: "power2.inOut",
        onUpdate: () => {
          this.engine.unfold_morph(cam.t);
          if (this.aOffset) this.aOffset.needsUpdate = true;
          if (this.stickBuf) this.stickBuf.needsUpdate = true;
        },
      })
      .to(
        cam,
        {
          polar: TOP.polar,
          azimuth: TOP.azimuth,
          duration: 1.0,
          ease: "power3.inOut",
          onUpdate: () => this.setOrbit(cam.polar, cam.azimuth, cam.radius),
        },
        0,
      )
      .to(this.shared.uHReveal, { value: 0, duration: 0.5, ease: "power2.in" }, 0)
      .to(this.shared.uFlat, { value: 1, duration: 0.6, ease: "power2.inOut" }, 0.35)
      .to(this.gridMat.uniforms.uOpacity, { value: 1, duration: 0.8, ease: "power2.out" }, 0.2);
  }

  // ------------------------------------------------------------------ view state

  setInspectOnly(on: boolean) {
    if (this.inspectOnly === on) return;
    this.cancelGesture();
    this.inspectOnly = on;
  }

  setMeasurement(indices: number[], value = "") {
    this.measuredValue = value;
    this.measurement = indices;
    this.tagsStale = true;
    this.dirty = true;
  }

  setTool(t: Tool) {
    this.tool = t;
    this.cancelGesture();
    this.hoop.visible = false;
    this.dirty = true;
  }
  setArmed(a: Armed) {
    this.armed = a;
  }
  setRing(n: number, aromatic: boolean) {
    this.ring = { n, aromatic };
  }

  setView(v: ViewMode) {
    this.view = v;
    this.setGlass(v === "fill" && !this.flat && !this.latticeOn && this.views.atoms > 0);
    if (v === "cloud" || v === "surface") {
      this.fieldKind = "density";
      this.volumeMat.uniforms.uMode.value = v === "cloud" ? 0 : 1;
      this.volumeMat.uniforms.uIso.value = 0.06;
      this.volumeMat.uniforms.uGain.value = v === "cloud" ? 0.36 : 1;
      this.fieldClock = 0;
      if (!this.flat) this.updateDensity(44);
    } else if (v !== "orbital") {
      this.hideField();
    }
    if (!this.flat && !this.touched) this.frame(true);
    this.dirty = true;
  }

  private setGlass(on: boolean) {
    this.glass.visible = on;
    this.glassDepth.visible = on;
  }

  private updateDensity(dim: number) {
    if (this.views.atoms === 0) {
      this.volume.visible = false;
      return;
    }
    this.engine.field_density(dim);
    // the grid may have grown WASM memory, which detaches every view the GPU uploads from
    this.sync();
    this.uploadField();
  }

  /** Show the orbital field the engine has just computed. */
  showOrbital() {
    this.fieldKind = "orbital";
    this.volumeMat.uniforms.uMode.value = 2;
    this.volumeMat.uniforms.uIso.value = 0.14;
    this.volumeMat.uniforms.uGain.value = 0.7;
    this.uploadField();
  }

  hideField() {
    this.fieldKind = null;
    this.volume.visible = false;
    this.dirty = true;
  }

  /**
   * Upload the engine's field as a half-float 3D texture. Filtering 32-bit floats is several
   * times slower on integrated GPUs, and 16 bits is more precision than the picture needs.
   */
  private uploadField() {
    const g = this.views.grid();
    if (g.dim < 2) return;
    if (!this.volumeTex || this.volumeTex.image.width !== g.dim) {
      this.volumeTex?.dispose();
      this.volumeData = new Uint16Array(g.data.length);
      const tex = new THREE.Data3DTexture(this.volumeData, g.dim, g.dim, g.dim);
      tex.format = THREE.RGBAFormat;
      tex.type = THREE.HalfFloatType;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.unpackAlignment = 1;
      this.volumeTex = tex;
      this.volumeMat.uniforms.uVol.value = tex;
    }
    const half = this.volumeData;
    for (let i = 0; i < half.length; i++) half[i] = g.data[i] < 1e-5 ? 0 : THREE.DataUtils.toHalfFloat(g.data[i]);
    this.volumeTex.needsUpdate = true;
    this.volumeMat.uniforms.uDim.value = g.dim;
    const size = g.box[3];
    this.volume.scale.setScalar(size);
    this.volume.position.set(g.box[0] + size / 2, g.box[1] + size / 2, g.box[2] + size / 2);
    this.volume.visible = !this.flat && !this.latticeOn;
    this.dirty = true;
  }

  setDipole(on: boolean) {
    const d = this.views.dipole;
    const mag = d.length >= 4 ? d[3] : 0;
    if (!on || this.flat || mag < 0.05) {
      this.dipoleArrow.visible = false;
    } else {
      this.measure();
      const centre = this.stageCentre;
      // chemists draw the arrow toward the negative end
      const dir = new THREE.Vector3(-d[0], -d[1], -d[2]).normalize();
      const len = Math.min(0.9 + mag * 0.7, 5);
      this.dipoleArrow.position.copy(centre).addScaledVector(dir, -len / 2);
      this.dipoleArrow.setDirection(dir);
      this.dipoleArrow.setLength(len, 0.42, 0.2);
      this.dipoleArrow.visible = true;
    }
    this.dirty = true;
  }

  updateGhost() {
    const g = this.views.ghost();
    const n = Math.min(g.length / 3, 512);
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const z = this.views.elements[i] ?? 6;
      const r = this.ballRadius(z) * 1.08;
      m.makeScale(r, r, r).setPosition(g[i * 3], g[i * 3 + 1], g[i * 3 + 2]);
      this.ghost.setMatrixAt(i, m);
    }
    this.ghost.count = n;
    this.ghost.instanceMatrix.needsUpdate = true;
    this.dirty = true;
  }

  // ------------------------------------------------------------------ lattice

  showLattice(on: boolean) {
    this.latticeOn = on;
    this.latticeAtoms.visible = on;
    this.latticeLines.visible = on;
    this.cellBox.visible = on;
    this.atoms.visible = !on && this.views.atoms > 0;
    this.sticks.visible = !on && this.views.sticks > 0;
    this.setGlass(!on && this.view === "fill" && !this.flat && this.views.atoms > 0);
    this.volume.visible = !on && this.fieldKind !== null && !this.flat;
    this.controls.enableRotate = on || !this.flat;
    if (on) {
      this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
      this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
      this.gridMat.uniforms.uOpacity.value = 0;
    } else {
      this.applyMode(this.flat, true);
    }
    this.tagsStale = true;
    this.dirty = true;
  }

  /** Rebind the lattice instancing to the engine's lattice buffers and grow it outward. */
  latticeChanged(a: number, grow: boolean) {
    const l = this.views.lattice();
    const n = l.elements.length;
    const color = new Float32Array(n * 3);
    const radius = new Float32Array(n);
    const state = new Float32Array(n);
    let rmax = 1;
    for (let i = 0; i < n; i++) {
      const c = this.colors.get(l.elements[i]) ?? this.colors.get(0)!;
      color[i * 3] = c.r;
      color[i * 3 + 1] = c.g;
      color[i * 3 + 2] = c.b;
      state[i] = this.kind(l.elements[i]) & 8;
      radius[i] = Math.min(this.info(l.elements[i]).rcov * 0.5, a * 0.19);
      rmax = Math.max(rmax, Math.hypot(l.positions[i * 3], l.positions[i * 3 + 1], l.positions[i * 3 + 2]));
    }
    const g = this.latticeAtoms.geometry;
    g.dispose();
    g.setAttribute("aOffset", new THREE.InstancedBufferAttribute(l.positions, 3));
    g.setAttribute("aColor", new THREE.InstancedBufferAttribute(color, 3));
    g.setAttribute("aRadius", new THREE.InstancedBufferAttribute(radius, 1));
    g.setAttribute("aAo", new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1));
    g.setAttribute("aState", new THREE.InstancedBufferAttribute(state, 1));
    this.latticeAtoms.count = n;
    const seg = new Float32Array(l.bonds.length * 3);
    for (let k = 0; k < l.bonds.length; k++) {
      const i = l.bonds[k];
      seg[k * 3] = l.positions[i * 3];
      seg[k * 3 + 1] = l.positions[i * 3 + 1];
      seg[k * 3 + 2] = l.positions[i * 3 + 2];
    }
    this.latticeLines.geometry.dispose();
    this.latticeLines.geometry = new THREE.BufferGeometry();
    this.latticeLines.geometry.setAttribute("position", new THREE.BufferAttribute(seg, 3));
    // outline the first unit cell
    let lo = [Infinity, Infinity, Infinity];
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) lo[c] = Math.min(lo[c], l.positions[i * 3 + c]);
    if (n === 0) lo = [0, 0, 0];
    const box = new THREE.BoxGeometry(a, a, a);
    box.translate(lo[0] + a / 2, lo[1] + a / 2, lo[2] + a / 2);
    this.cellBox.geometry.dispose();
    this.cellBox.geometry = new THREE.EdgesGeometry(box);
    box.dispose();
    gsap.killTweensOf(this.latticeUniforms.uGrow);
    if (grow && !this.reduced) {
      this.latticeUniforms.uGrow.value = a * 0.6;
      gsap.to(this.latticeUniforms.uGrow, {
        value: rmax + 2,
        duration: 0.9,
        ease: "power2.out",
        onUpdate: () => (this.dirty = true),
      });
    } else {
      this.latticeUniforms.uGrow.value = 1e6;
    }
    this.frame(true);
    this.dirty = true;
  }

  // ------------------------------------------------------------------ picking

  private ray(cx: number, cy: number): THREE.Ray {
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.raycaster.ray;
  }

  private pos(i: number, out = new THREE.Vector3()): THREE.Vector3 {
    const p = this.views.positions;
    return out.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
  }

  private onGrid(ray: THREE.Ray): THREE.Vector3 | null {
    return ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3());
  }

  private pickAtom(ray: THREE.Ray): number {
    const v = this.views;
    let best = -1;
    let bestT = Infinity;
    const c = new THREE.Vector3();
    const oc = new THREE.Vector3();
    for (let i = 0; i < v.atoms; i++) {
      if (this.shared.uShowH.value === 0 && v.elements[i] === 1) continue;
      this.pos(i, c);
      const R = this.flat ? 0.45 : Math.max(this.ballRadius(v.elements[i]) * this.shared.uBall.value * 1.15, 0.18);
      oc.subVectors(c, ray.origin);
      const tca = oc.dot(ray.direction);
      if (tca < 0) continue;
      const d2 = oc.lengthSq() - tca * tca;
      if (d2 > R * R) continue;
      const t = tca - Math.sqrt(R * R - d2);
      if (t < bestT) {
        bestT = t;
        best = i;
      }
    }
    return best;
  }

  private pickBond(ray: THREE.Ray): number {
    const v = this.views;
    const nb = v.bonds.length / 3;
    let best = -1;
    let bestT = Infinity;
    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const u = new THREE.Vector3();
    const w0 = new THREE.Vector3();
    const thr = this.flat ? 0.3 : 0.17;
    for (let k = 0; k < nb; k++) {
      if (this.shared.uShowH.value === 0 && (v.elements[v.bonds[k * 3]] === 1 || v.elements[v.bonds[k * 3 + 1]] === 1)) continue;
      this.pos(v.bonds[k * 3], p0);
      this.pos(v.bonds[k * 3 + 1], p1);
      u.subVectors(p1, p0);
      w0.subVectors(p0, ray.origin);
      const a = u.dot(u);
      const b = u.dot(ray.direction);
      const d = u.dot(w0);
      const e = ray.direction.dot(w0);
      const den = a - b * b;
      if (den < 1e-9) continue;
      const s = (b * e - d) / den;
      if (s < 0.18 || s > 0.82) continue;
      const t = (a * e - b * d) / den;
      if (t < 0) continue;
      const dist = p0.clone().addScaledVector(u, s).distanceTo(ray.origin.clone().addScaledVector(ray.direction, t));
      if (dist < thr && t < bestT) {
        bestT = t;
        best = k;
      }
    }
    return best;
  }

  private screen(p: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const q = p.clone().project(this.camera);
    const w = this.dom.clientWidth;
    const h = this.dom.clientHeight;
    return { x: (q.x * 0.5 + 0.5) * w, y: (-q.y * 0.5 + 0.5) * h, visible: q.z < 1 && q.z > -1 };
  }

  // ------------------------------------------------------------------ selection

  select(atom: number, bond: [number, number] | null) {
    this.selAtom = atom;
    this.selBond = bond;
    this.paintState();
    this.listener.selection({ atom: atom >= 0 ? atom : null, bond });
  }

  private guard(fn: () => void): boolean {
    try {
      fn();
      return true;
    } catch (e) {
      this.listener.notice(message(e), "error");
      return false;
    }
  }

  private armedFragment(): string {
    return this.armed.kind === "fragment" ? this.armed.smiles : fragmentFor(this.info(this.armed.z).sym);
  }

  // ------------------------------------------------------------------ pointer tools

  private cancelGesture() {
    if (this.dragging && this.dragAtom >= 0) this.engine.drag_end(this.dragAtom);
    if (this.twisting) {
      this.engine.twist_end();
      this.listener.twist(null);
    }
    this.dragging = false;
    this.dragAtom = -1;
    this.twisting = null;
    this.arrowFrom = -1;
    this.down = null;
    this.readDef = null;
    this.tagsStale = true;
    this.arrowPath.style.display = "none";
    this.rubber.style.display = "none";
    this.controls.enabled = true;
  }

  private onDown = (ev: PointerEvent) => {
    if (this.passive || ev.button !== 0 || this.latticeOn || this.unfolding) return;
    if (this.views.refresh()) this.rebind();
    const ray = this.ray(ev.clientX, ev.clientY);
    const atom = this.pickAtom(ray);
    const bond = atom < 0 ? this.pickBond(ray) : -1;
    this.down = { x: ev.clientX, y: ev.clientY, atom, bond, moved: false, id: ev.pointerId };
    if (this.inspectOnly) return;
    const grab = () => {
      this.controls.enabled = false;
      this.dom.setPointerCapture(ev.pointerId);
    };
    if (this.flat) {
      // on the grid, a press on an atom or bond belongs to the tool; empty space pans
      if (atom >= 0 || bond >= 0 || this.tool === "build" || this.tool === "ring") grab();
      return;
    }
    if (this.tool === "select" && atom >= 0) {
      grab();
      this.dragAtom = atom;
      const n = this.camera.getWorldDirection(new THREE.Vector3());
      this.dragPlane.setFromNormalAndCoplanarPoint(n, this.pos(atom));
    } else if (this.tool === "twist" && bond >= 0) {
      const a = this.views.bonds[bond * 3];
      const b = this.views.bonds[bond * 3 + 1];
      if (
        this.guard(() => {
          const start = this.engine.twist_begin(a, b);
          this.twisting = { a, b, x0: ev.clientX, y0: ev.clientY, acc: 0, last: 0 };
          this.listener.twist({ a, b, angle: start });
        })
      ) {
        grab();
        this.selBond = [a, b];
        this.selAtom = -1;
        this.paintState();
        this.listener.selection({ atom: null, bond: [a, b] });
      }
    } else if (this.tool === "arrow" && atom >= 0) {
      grab();
      this.arrowFrom = atom;
      this.paintState();
    } else if ((this.tool === "build" || this.tool === "erase") && (atom >= 0 || bond >= 0)) {
      grab();
    }
  };

  private onMove = (ev: PointerEvent) => {
    if (this.instrumentView) {
      this.pointer = { x: ev.clientX, y: ev.clientY };
      this.pointerChanged = true;
    }
    if (this.passive || this.latticeOn || this.unfolding) return;
    const d = this.down;
    if (!d) {
      this.hover(ev.clientX, ev.clientY);
      return;
    }
    if (!d.moved && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 5) d.moved = true;
    if (!d.moved || this.inspectOnly) return;
    const ray = this.ray(ev.clientX, ev.clientY);
    if (this.flat) {
      if (d.atom < 0) return;
      const p = this.onGrid(ray);
      if (!p) return;
      if (this.tool === "select") {
        this.engine.drag_to(d.atom, p.x, p.y, 0);
        if (this.aOffset) this.aOffset.needsUpdate = true;
        if (this.stickBuf) this.stickBuf.needsUpdate = true;
        this.dirty = true;
      } else if (this.tool === "build") {
        const from = this.screen(this.pos(d.atom));
        const target = this.pickAtom(ray);
        const snap = target >= 0 && target !== d.atom ? this.pos(target) : this.snapFrom(d.atom, p);
        const to = this.screen(snap);
        this.rubber.setAttribute("x1", String(from.x));
        this.rubber.setAttribute("y1", String(from.y));
        this.rubber.setAttribute("x2", String(to.x));
        this.rubber.setAttribute("y2", String(to.y));
        this.rubber.style.display = "";
      }
      return;
    }
    if (this.dragAtom >= 0) {
      if (!this.dragging) {
        this.dragging = true;
        this.engine.drag_begin(this.dragAtom);
      }
      const p = ray.intersectPlane(this.dragPlane, new THREE.Vector3());
      if (p) this.engine.drag_to(this.dragAtom, p.x, p.y, p.z);
    } else if (this.twisting) {
      const t = this.twisting;
      const sa = this.screen(this.pos(t.a));
      const sb = this.screen(this.pos(t.b));
      const ax = sb.x - sa.x;
      const ay = sb.y - sa.y;
      const len = Math.hypot(ax, ay);
      let delta: number;
      if (len > 26) {
        // drag across the bond to spin it
        delta = ((ev.clientX - t.x0) * (-ay / len) + (ev.clientY - t.y0) * (ax / len)) / 70;
      } else {
        // looking down the bond (a Newman projection): turn around it like a dial
        const mx = (sa.x + sb.x) / 2;
        const my = (sa.y + sb.y) / 2;
        const r = this.dom.getBoundingClientRect();
        const now = Math.atan2(ev.clientY - r.top - my, ev.clientX - r.left - mx);
        const then = Math.atan2(t.y0 - r.top - my, t.x0 - r.left - mx);
        let step = now - then - t.last;
        while (step > Math.PI) step -= 2 * Math.PI;
        while (step < -Math.PI) step += 2 * Math.PI;
        t.acc += step;
        t.last = now - then;
        delta = t.acc;
      }
      this.engine.twist_set(delta);
    } else if (this.arrowFrom >= 0) {
      const from = this.screen(this.pos(this.arrowFrom));
      const r = this.dom.getBoundingClientRect();
      const target = this.pickAtom(ray);
      const to = target >= 0 && target !== this.arrowFrom ? this.screen(this.pos(target)) : { x: ev.clientX - r.left, y: ev.clientY - r.top };
      const mx = (from.x + to.x) / 2;
      const my = (from.y + to.y) / 2;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      this.arrowPath.setAttribute("d", `M ${from.x} ${from.y} Q ${mx - dy * 0.35} ${my + dx * 0.35} ${to.x} ${to.y}`);
      this.arrowPath.style.display = "";
      if (target !== this.hoverAtom) {
        this.hoverAtom = target === this.arrowFrom ? -1 : target;
        this.paintState();
      }
    }
  };

  private snapFrom(atom: number, p: THREE.Vector3): THREE.Vector3 {
    const a = this.pos(atom);
    const ang = Math.round(Math.atan2(p.y - a.y, p.x - a.x) / (Math.PI / 6)) * (Math.PI / 6);
    return new THREE.Vector3(a.x + 1.5 * Math.cos(ang), a.y + 1.5 * Math.sin(ang), 0);
  }

  private onUp = (ev: PointerEvent) => {
    const d = this.down;
    if (!d) return;
    this.down = null;
    this.controls.enabled = true;
    if (this.dom.hasPointerCapture(d.id)) this.dom.releasePointerCapture(d.id);
    this.rubber.style.display = "none";
    this.arrowPath.style.display = "none";
    if (ev.type === "pointercancel") {
      this.cancelGesture();
      return;
    }
    if (this.views.refresh()) this.rebind();
    const ray = this.ray(ev.clientX, ev.clientY);
    if (this.inspectOnly) {
      if (!d.moved) {
        const k = d.bond * 3;
        this.select(d.atom, k < 0 ? null : [this.views.bonds[k], this.views.bonds[k + 1]]);
      }
      return;
    }
    if (this.flat) this.upFlat(d, ray);
    else this.upModel(d, ray);
  };

  private upFlat(d: NonNullable<ValenceScene["down"]>, ray: THREE.Ray) {
    const e = this.engine;
    const p = this.onGrid(ray);
    const bondPair = (k: number): [number, number] => [this.views.bonds[k * 3], this.views.bonds[k * 3 + 1]];
    if (this.tool === "select") {
      if (d.moved) {
        if (d.atom >= 0) this.listener.topology();
        return;
      }
      if (d.atom >= 0) this.select(d.atom, null);
      else if (d.bond >= 0) this.select(-1, bondPair(d.bond));
      else this.select(-1, null);
      return;
    }
    if (this.tool === "erase") {
      if (d.moved) return;
      if (d.atom >= 0) this.guard(() => e.delete_atom(d.atom));
      else if (d.bond >= 0) {
        const [a, b] = bondPair(d.bond);
        this.guard(() => e.set_bond_order(a, b, 0));
      }
      this.select(-1, null);
      this.touch();
      return;
    }
    if (this.tool === "ring") {
      if (d.moved || !p) return;
      const [a, b] = d.bond >= 0 ? bondPair(d.bond) : [-1, -1];
      this.guard(() => e.sketch_ring(this.ring.n, this.ring.aromatic, p.x, p.y, d.atom, a, b));
      this.touch();
      return;
    }
    if (this.tool !== "build") {
      if (!d.moved) this.listener.notice("Fold the sketch into 3D to use this tool.", "info");
      return;
    }
    if (d.atom >= 0) {
      if (d.moved && p) {
        const target = this.pickAtom(ray);
        if (target >= 0 && target !== d.atom) {
          this.guard(() => e.sketch_bond(d.atom, target, 0));
        } else if (this.armed.kind === "element") {
          const z = this.armed.z;
          const q = this.snapFrom(d.atom, p);
          this.guard(() => {
            const i = e.sketch_add_atom(z, q.x, q.y);
            e.sketch_bond(d.atom, i, 1);
          });
        }
      } else if (this.armed.kind === "fragment") {
        const frag = this.armed.smiles;
        this.guard(() => e.attach(d.atom, frag));
      } else if (this.views.elements[d.atom] !== this.armed.z) {
        const z = this.armed.z;
        this.guard(() => e.set_element(d.atom, z));
      } else {
        // clicking an atom with its own element armed grows the chain by one
        this.guard(() => e.attach(d.atom, this.armedFragment()));
      }
    } else if (d.bond >= 0 && !d.moved) {
      const [a, b] = bondPair(d.bond);
      this.guard(() => e.sketch_bond(a, b, 0));
    } else if (!d.moved && p) {
      if (this.armed.kind === "element") {
        const z = this.armed.z;
        this.guard(() => e.sketch_add_atom(z, p.x, p.y));
      } else {
        this.listener.notice(`Click an atom to attach ${this.armed.name}.`, "info");
      }
    }
    this.touch();
  }

  private upModel(d: NonNullable<ValenceScene["down"]>, ray: THREE.Ray) {
    const e = this.engine;
    const bondPair = (k: number): [number, number] => [this.views.bonds[k * 3], this.views.bonds[k * 3 + 1]];
    if (this.dragAtom >= 0) {
      const i = this.dragAtom;
      this.dragAtom = -1;
      if (this.dragging) {
        this.dragging = false;
        e.drag_end(i);
        this.touch();
      } else {
        this.select(i, null);
      }
      return;
    }
    if (this.twisting) {
      this.twisting = null;
      e.twist_end();
      this.readDef = null;
      this.tagsStale = true;
      this.listener.twist(null);
      return;
    }
    if (this.arrowFrom >= 0) {
      const from = this.arrowFrom;
      this.arrowFrom = -1;
      const to = this.pickAtom(ray);
      this.hoverAtom = -1;
      if (to >= 0 && to !== from) {
        this.guard(() => this.listener.notice(e.curly_arrow(from, to), "info"));
        this.select(-1, null);
        this.touch();
      } else {
        this.paintState();
      }
      return;
    }
    if (d.moved) return;
    if (this.tool === "build") {
      if (d.atom >= 0) {
        const frag = this.armedFragment();
        this.guard(() => {
          const i = e.attach(d.atom, frag);
          this.selAtom = i;
          this.selBond = null;
        });
        this.touch();
        this.listener.selection({ atom: this.selAtom >= 0 ? this.selAtom : null, bond: null });
      } else if (this.armed.kind === "element") {
        const z = this.armed.z;
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()), this.controls.target);
        const p = ray.intersectPlane(plane, new THREE.Vector3());
        if (p) this.guard(() => e.spawn(z, p.x, p.y, p.z));
        this.touch();
      } else {
        this.listener.notice(`Click an atom to attach ${this.armed.name}.`, "info");
      }
      return;
    }
    if (this.tool === "erase") {
      if (d.atom >= 0) this.guard(() => e.delete_atom(d.atom));
      else if (d.bond >= 0) {
        const [a, b] = bondPair(d.bond);
        const order = this.views.bonds[d.bond * 3 + 2];
        this.guard(() => e.set_bond_order(a, b, order === AROMATIC ? 0 : order - 1));
      } else return;
      this.select(-1, null);
      this.touch();
      return;
    }
    if (d.atom >= 0) this.select(d.atom, null);
    else if (d.bond >= 0) this.select(-1, bondPair(d.bond));
    else this.select(-1, null);
  }

  private onLeave = () => {
    this.pointer = null;
    this.pointerChanged = true;
    if (!this.down && (this.hoverAtom >= 0 || this.hoverBond >= 0)) {
      this.hoverAtom = -1;
      this.hoverBond = -1;
      this.hoop.visible = false;
      this.paintState();
    }
  };

  private hover(cx: number, cy: number) {
    if (this.views.atoms === 0) return;
    const ray = this.ray(cx, cy);
    const atom = this.pickAtom(ray);
    const bond = atom < 0 ? this.pickBond(ray) : -1;
    if (atom === this.hoverAtom && bond === this.hoverBond) return;
    this.hoverAtom = atom;
    this.hoverBond = bond;
    this.dom.style.cursor = atom >= 0 || bond >= 0 ? "pointer" : "";
    // rotation hoop on single bonds while the twist tool is armed
    let hoop = false;
    if (!this.flat && this.tool === "twist" && bond >= 0 && this.views.bonds[bond * 3 + 2] === 1) {
      const a = this.pos(this.views.bonds[bond * 3]);
      const b = this.pos(this.views.bonds[bond * 3 + 1]);
      this.hoop.position.copy(a).add(b).multiplyScalar(0.5);
      this.hoop.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.sub(a).normalize());
      hoop = true;
    }
    this.hoop.visible = hoop;
    this.paintState();
  }

  /** Drop from the dock (HTML drag and drop): attach to the atom under the pointer. */
  dropAt(cx: number, cy: number, armed: Armed): boolean {
    if (this.latticeOn) return false;
    if (this.views.refresh()) this.rebind();
    const ray = this.ray(cx, cy);
    const atom = this.pickAtom(ray);
    const e = this.engine;
    const frag = armed.kind === "fragment" ? armed.smiles : fragmentFor(this.info(armed.z).sym);
    let ok = false;
    if (atom >= 0) ok = this.guard(() => e.attach(atom, frag));
    else if (armed.kind === "element") {
      const p = this.flat
        ? this.onGrid(ray)
        : ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()), this.controls.target), new THREE.Vector3());
      if (p) ok = this.guard(() => e.spawn(armed.z, p.x, p.y, p.z));
    } else {
      this.listener.notice(`Drop ${armed.name} on an atom.`, "info");
    }
    this.hoverAtom = -1;
    this.touch();
    return ok;
  }

  /** Highlight the atom under a dock item being dragged over the canvas. */
  dragOver(cx: number, cy: number) {
    const atom = this.pickAtom(this.ray(cx, cy));
    if (atom !== this.hoverAtom) {
      this.hoverAtom = atom;
      this.paintState();
    }
  }

  // ------------------------------------------------------------------ presenting

  /** Stage mode: the canvas only displays. */
  setPassive() {
    this.passive = true;
    this.cancelGesture();
  }

  /** The opaque WebGL surface, drawing ink and labels must agree with the projector theme. */
  setStageSurface(ground: StageSettings["ground"]) {
    const dark = ground === "black" || ground === "graphite";
    this.gridStrength = ground === "grid" ? 0.32 : 0;
    this.studio.setPaper(ground === "black" ? 0 : ground === "graphite" ? 0.024 : 1, this.gridStrength);
    this.shared.uInk.value.set(dark ? "#f4f5f6" : INK);
    this.gridMat.uniforms.uColor.value.set(dark ? "#ffffff" : "#25313a");
    this.dirty = true;
  }

  /** Controller mode: report the user's camera moves through the listener. */
  reportCamera(on: boolean) {
    this.reporting = on;
  }

  /** This view, relative to the framed view, so a stage of another shape can match it. */
  cameraPose(): CamPose {
    const o = this.orbitNow();
    const f = this.fit(o.polar, o.azimuth);
    const t = this.controls.target;
    return { p: o.polar, a: o.azimuth, k: o.radius / Math.max(f.dist, 1e-3), t: [t.x - f.target.x, t.y - f.target.y, t.z - f.target.z] };
  }

  /** Restore a saved view relative to this canvas and the molecule it now contains. */
  restorePose(pose: CamPose) {
    if (this.busyAnimating() || this.flat || this.latticeOn) return;
    this.framing?.kill();
    this.touched = true;
    const { target, dist } = this.fit(pose.p, pose.a);
    this.controls.target.copy(target).add(new THREE.Vector3(...pose.t));
    this.setOrbit(pose.p, pose.a, THREE.MathUtils.clamp(dist * pose.k, this.controls.minDistance, this.controls.maxDistance));
    this.controls.update();
    this.dirty = true;
    if (this.reporting) this.listener.camera?.(this.cameraPose());
  }

  private reportPose(now: number, moved: boolean) {
    // Slow devices can take longer than the pointer grace period to damp rotation.
    const live = this.userCam || this.controls.autoRotate || now < this.userCamUntil || (this.finalPose && moved);
    if (moved && live && now - this.lastPoseAt > 45) {
      this.lastPoseAt = now;
      this.listener.camera?.(this.cameraPose());
    } else if (!live && this.finalPose) {
      // one exact pose once the camera has come to rest
      this.finalPose = false;
      this.listener.camera?.(this.cameraPose());
    }
  }

  /** Ease the camera toward a controller's pose; null hands the camera back to auto-framing. */
  follow(pose: CamPose | null) {
    this.goal = pose;
    if (pose) {
      this.touched = true;
      this.framing?.kill();
    }
    this.dirty = true;
  }

  private easeFollow(dt: number) {
    const g = this.goal;
    if (!g || this.timeline?.isActive() || this.controls.autoRotate || dt <= 0) return;
    const f = this.fit(g.p, g.a);
    const o = this.orbitNow();
    const t = this.controls.target;
    let da = g.a - o.azimuth;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const dist = f.dist * g.k;
    const tx = f.target.x + g.t[0];
    const ty = f.target.y + g.t[1];
    const tz = f.target.z + g.t[2];
    const err = Math.abs(da) + Math.abs(g.p - o.polar) + (Math.abs(dist - o.radius) + Math.hypot(tx - t.x, ty - t.y, tz - t.z)) / Math.max(dist, 1);
    if (err < 2e-4) return;
    // critically damped feel: about 120 ms to close most of the gap, whatever the frame rate
    const k = 1 - Math.exp(-dt / 0.12);
    t.set(t.x + (tx - t.x) * k, t.y + (ty - t.y) * k, t.z + (tz - t.z) * k);
    this.setOrbit(o.polar + (g.p - o.polar) * k, o.azimuth + da * k, o.radius + (dist - o.radius) * k);
    this.dirty = true;
  }

  /** Keep these fractions of the screen clear of the molecule when framing. */
  setInsets(top: number, bottom: number, side: number) {
    const i = this.insets;
    if (i && i.top === top && i.bottom === bottom && i.side === side) return;
    this.insets = { top, bottom, side };
    if (!this.touched && !this.timeline?.isActive()) this.frame(true);
    this.dirty = true;
  }

  setTurntable(on: boolean, speed: number) {
    if (this.turntable && !on && this.reporting) this.finalPose = true;
    this.turntable = on;
    this.controls.autoRotateSpeed = speed;
    if (on) this.goal = null;
    this.dirty = true;
  }

  /** Busy with an animation of its own (folding, flattening): corrections wait. */
  busyAnimating(): boolean {
    return this.unfolding || !!this.timeline?.isActive();
  }

  setLabels(mode: LabelMode) {
    if (mode === this.labelMode) return;
    this.labelMode = mode;
    this.syncHydrogens();
    this.buildLabels();
    this.tagsStale = true;
    this.dirty = true;
  }

  private buildLabels() {
    this.labelDefs = [];
    if (this.flat || this.labelMode === "off") return;
    const v = this.views;
    for (let i = 0; i < v.atoms; i++) {
      const z = v.elements[i];
      if (this.labelMode === "hetero" && (z === 6 || z === 1)) continue;
      if ((this.labelMode === "heavy" || this.shared.uShowH.value === 0) && z === 1) continue;
      let text = this.info(z).sym;
      const formal = (JSON.parse(this.engine.atom_info(i)) as AtomInfo | null)?.charge ?? 0;
      if (formal !== 0) text += (Math.abs(formal) > 1 ? Math.abs(formal) : "") + (formal > 0 ? "+" : "−");
      this.labelDefs.push({ text, cls: "tag tag-label", atom: i, z });
    }
  }

  setBeacon(on: boolean) {
    this.beaconOn = on;
    this.dirty = true;
  }

  /**
   * Run a curly-arrow mechanism and replay it for the room: the arrow the presenter drew, plus
   * one for each bond that broke, from that bond to the atom that kept its electrons (the
   * leaving group). Both are drawn on the geometry from just before the electrons moved.
   */
  flashMechanism<T>(from: number, to: number, run: () => T): T {
    if (this.views.refresh()) this.rebind();
    const n = this.views.atoms;
    const pos = Float32Array.from(this.views.positions);
    const pair = (k: number, b: Uint32Array) => `${Math.min(b[k * 3], b[k * 3 + 1])}:${Math.max(b[k * 3], b[k * 3 + 1])}`;
    const before = new Set<string>();
    for (let k = 0; k < this.views.bonds.length / 3; k++) before.add(pair(k, this.views.bonds));
    const charge = (i: number) => (JSON.parse(this.engine.atom_info(i)) as AtomInfo | null)?.charge ?? 0;
    const q0 = Array.from({ length: n }, (_, i) => charge(i));
    const r = run();
    if (this.views.refresh()) this.rebind();
    const at = (i: number) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    const ends: { from: THREE.Vector3; to: THREE.Vector3 }[] = [];
    if (from < n && to < n) ends.push({ from: at(from), to: at(to) });
    const after = new Set<string>();
    for (let k = 0; k < this.views.bonds.length / 3; k++) after.add(pair(k, this.views.bonds));
    if (this.views.atoms === n) {
      for (const key of before) {
        if (after.has(key)) continue;
        const [a, b] = key.split(":").map(Number);
        const sink = charge(a) - q0[a] <= charge(b) - q0[b] ? a : b;
        ends.push({ from: at(a).add(at(b)).multiplyScalar(0.5), to: at(sink) });
      }
    }
    this.clearFlash();
    const ns = "http://www.w3.org/2000/svg";
    this.flash = {
      start: performance.now(),
      arrows: ends.map((e) => {
        const path = document.createElementNS(ns, "path");
        for (const [k, v] of Object.entries({ fill: "none", stroke: SIGNAL, "stroke-width": "3", "stroke-linecap": "round", pathLength: "1" })) path.setAttribute(k, v);
        this.overlay.appendChild(path);
        return { ...e, path };
      }),
    };
    this.dirty = true;
    return r;
  }

  private clearFlash() {
    this.flash?.arrows.forEach((a) => a.path.remove());
    this.flash = null;
  }

  /** Show the controller's twist: the hoop around the bond and the live dihedral. */
  mirrorTwist(a: number, b: number) {
    if (a < 0) {
      this.twin = null;
      this.readDef = null;
      this.hoop.visible = false;
    } else {
      this.twin = { a, b };
    }
    this.tagsStale = true;
    this.dirty = true;
  }

  private animateOverlays(now: number) {
    const n = this.views.atoms;
    // spotlight
    const sel = this.selAtom >= 0 && this.selAtom < n ? this.selAtom : -1;
    const bond = this.selBond && this.selBond[0] < n && this.selBond[1] < n ? this.selBond : null;
    const lit = this.beaconOn && !this.latticeOn && (sel >= 0 || bond !== null);
    if (lit) {
      const p = new THREE.Vector3();
      let r: number;
      if (sel >= 0) {
        this.pos(sel, p);
        const z = this.views.elements[sel];
        r = this.flat ? 0.55 : this.view === "fill" ? this.info(z).rvdw * 0.82 : this.ballRadius(z) * 1.75 + 0.12;
      } else {
        const q = new THREE.Vector3();
        this.pos(bond![0], p).add(this.pos(bond![1], q)).multiplyScalar(0.5);
        r = 0.42;
      }
      const phase = ((now % 1500) / 1500);
      this.beacon.position.copy(p);
      this.beacon.quaternion.copy(this.camera.quaternion);
      this.beacon.scale.setScalar(r * (1 + 0.04 * Math.sin(now / 160)));
      this.ping.position.copy(p);
      this.ping.quaternion.copy(this.camera.quaternion);
      this.ping.scale.setScalar(r * (1 + 1.1 * phase));
      (this.ping.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - phase) ** 2;
      this.dirty = true;
    }
    if (this.beacon.visible !== lit) {
      this.beacon.visible = lit;
      this.ping.visible = lit;
      this.dirty = true;
    }
    // curly-arrow replay: the first arrow draws itself, the leaving group's follows it
    const f = this.flash;
    if (f) {
      const age = now - f.start;
      if (age > 3400) this.clearFlash();
      else {
        f.arrows.forEach((arrow, k) => {
          const t = age - k * 380;
          const a = this.screen(arrow.from);
          const b = this.screen(arrow.to);
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          // pull the head back so it stops at the atom's edge, not its centre
          const len = Math.max(Math.hypot(dx, dy), 1);
          const pull = Math.min(14, len * 0.2);
          const bx = b.x - (dx / len) * pull;
          const by = b.y - (dy / len) * pull;
          const bend = k === 0 ? 0.35 : -0.35;
          const mx = (a.x + bx) / 2 - dy * bend;
          const my = (a.y + by) / 2 + dx * bend;
          const draw = Math.min(Math.max(t / 560, 0), 1);
          const p = arrow.path;
          p.setAttribute("d", `M ${a.x} ${a.y} Q ${mx} ${my} ${bx} ${by}`);
          p.style.strokeDasharray = "1";
          p.style.strokeDashoffset = String((1 - draw) ** 3);
          if (draw > 0.9) p.setAttribute("marker-end", "url(#vl-head)");
          else p.removeAttribute("marker-end");
          p.style.opacity = String(t <= 0 ? 0 : age > 2800 ? 1 - (age - 2800) / 600 : 1);
        });
      }
      this.dirty = true;
    }
    // mirrored twist
    const t = this.twin;
    if (t && t.a < n && t.b < n && !this.flat) {
      const angle = this.engine.twist_angle();
      const text = `${angle.toFixed(0)}°`;
      if (this.readDef?.text !== text) {
        this.readDef = { text, cls: "tag tag-read", bond: [t.a, t.b], lift: 34 };
        this.tagsStale = true;
      }
      const a = this.pos(t.a);
      const b = this.pos(t.b);
      this.hoop.position.copy(a).add(b).multiplyScalar(0.5);
      this.hoop.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.sub(a).normalize());
      if (!this.hoop.visible) this.hoop.visible = true;
    }
  }

  // ------------------------------------------------------------------ tags

  private buildFlatTags() {
    this.flatDefs = [];
    if (!this.flat) return;
    const v = this.views;
    const sub = ["", "", "₂", "₃", "₄"];
    for (let i = 0; i < v.atoms; i++) {
      const z = v.elements[i];
      const info = JSON.parse(this.engine.atom_info(i)) as AtomInfo;
      if (z === 6 && info.degree > 0 && info.charge === 0 && info.isotope === 0) continue;
      let text = info.sym;
      if (info.implicitH > 0) text += "H" + (sub[info.implicitH] ?? String(info.implicitH));
      if (info.charge !== 0) text += (Math.abs(info.charge) > 1 ? Math.abs(info.charge) : "") + (info.charge > 0 ? "+" : "−");
      if (info.isotope > 0) text = String(info.isotope) + text;
      this.flatDefs.push({ text, cls: "tag tag-atom", atom: i, z });
    }
  }

  /** R/S and E/Z chips, positioned on their atoms and bonds. */
  setStereoTags(stereo: { atom: number; label: string }[], ez: { a: number; b: number; label: string }[]) {
    this.stereoDefs = [
      ...stereo.map((s) => ({ text: s.label, cls: "tag tag-chip", kind: "rs", atom: s.atom, lift: 26 })),
      ...ez.map((s) => ({ text: s.label, cls: "tag tag-chip", kind: "ez", bond: [s.a, s.b] as [number, number], lift: 18 })),
    ];
    this.tagsStale = true;
    this.dirty = true;
  }

  private updateTwistRead() {
    const t = this.twisting;
    if (!t) return;
    const angle = this.engine.twist_angle();
    this.readDef = { text: `${angle.toFixed(0)}°`, cls: "tag tag-read", bond: [t.a, t.b], lift: 34 };
    this.tagsStale = true;
    if (this.frameNo % 3 === 0) this.listener.twist({ a: t.a, b: t.b, angle });
    const a = this.pos(t.a);
    const b = this.pos(t.b);
    this.hoop.position.copy(a).add(b).multiplyScalar(0.5);
    this.hoop.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.sub(a).normalize());
    this.hoop.visible = true;
  }

  private placeTags() {
    const picks = this.latticeOn || this.flat || this.measurement.some(i => i >= this.views.atoms) ? [] : this.measurement;
    if (picks.length >= 2 && this.measuredValue) {
      const labels = picks.map(i => this.info(this.views.elements[i]).sym + (i + 1));
      this.annotation.draw(picks.map(i => this.pos(i)), labels, this.measuredValue,
        p => this.screen(p), this.dom.clientWidth, this.dom.clientHeight);
    } else this.annotation.hide();
    if (picks.length > 1) {
      const points = picks.map(i => this.screen(this.pos(i)));
      this.guide.setAttribute("points", points.every(p => p.visible) ? points.map(p => `${p.x},${p.y}`).join(" ") : "");
    } else if (this.guide.hasAttribute("points")) this.guide.removeAttribute("points");
    if (this.tagsStale) {
      this.tagsStale = false;
      const defs: TagDef[] = this.latticeOn ? [] : this.flat ? this.flatDefs : [...this.labelDefs, ...this.stereoDefs];
      picks.forEach((atom, k) => defs.push({ atom, cls: "tag measure-pin", text: String(k + 1) }));
      if (this.readDef && !this.latticeOn) defs.push(this.readDef);
      while (this.tags.length < defs.length) {
        const el = document.createElement("span");
        this.tagLayer.appendChild(el);
        this.tags.push({ el, lift: 0 });
      }
      this.tags.forEach((t, k) => {
        const def = defs[k];
        if (!def) {
          t.el.style.display = "none";
          t.atom = undefined;
          t.bond = undefined;
          return;
        }
        t.el.style.display = "";
        t.el.className = def.cls;
        if (def.kind) t.el.dataset.kind = def.kind;
        else delete t.el.dataset.kind;
        if (t.el.textContent !== def.text) t.el.textContent = def.text;
        t.el.style.color = def.z === undefined || def.z === 1 || def.z === 6 ? "" : swatch(this.info(def.z).color);
        t.atom = def.atom;
        t.bond = def.bond;
        t.lift = def.lift ?? 0;
      });
    }
    const n = this.views.atoms;
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    for (const t of this.tags) {
      if (t.atom === undefined && !t.bond) continue;
      if (t.atom !== undefined) {
        if (t.atom >= n) {
          t.el.style.display = "none";
          continue;
        }
        this.pos(t.atom, p);
      } else if (t.bond) {
        if (t.bond[0] >= n || t.bond[1] >= n) {
          t.el.style.display = "none";
          continue;
        }
        this.pos(t.bond[0], p).add(this.pos(t.bond[1], q)).multiplyScalar(0.5);
      }
      const s = this.screen(p);
      t.el.style.visibility = s.visible ? "visible" : "hidden";
      t.el.style.transform = `translate3d(${s.x.toFixed(1)}px, ${(s.y - t.lift).toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }

  // ------------------------------------------------------------------ energy trace

  attachTrace(canvas: HTMLCanvasElement | null) {
    this.traceCanvas = canvas;
    this.drawTrace();
  }

  private pushTrace(e: number) {
    if (this.traceLen < this.trace.length) this.trace[this.traceLen++] = e;
    else {
      this.trace.copyWithin(0, 1);
      this.trace[this.trace.length - 1] = e;
    }
    this.drawTrace();
  }

  private drawTrace() {
    const c = this.traceCanvas;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio, 2);
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const floor = this.traceFloor();
    const n = this.traceLen;
    if (n < 2) return;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < n; i++) {
      // log scale: the first steps of a fold shed thousands of kcal/mol
      const v = Math.log10(Math.max(this.trace[i] - floor, 0) + 1);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    const span = Math.max(hi - lo, 1e-3);
    const y = (i: number) => {
      const v = Math.log10(Math.max(this.trace[i] - floor, 0) + 1);
      return h - 8 - ((v - lo) / span) * (h - 14);
    };
    const x = (i: number) => (i / (n - 1)) * (w - 10) + 5;
    const line = new Path2D();
    line.moveTo(x(0), y(0));
    for (let i = 1; i < n; i++) line.lineTo(x(i), y(i));
    const area = new Path2D(line);
    area.lineTo(x(n - 1), h);
    area.lineTo(x(0), h);
    const fade = ctx.createLinearGradient(0, 0, 0, h);
    fade.addColorStop(0, "rgba(50,65,80,0.35)");
    fade.addColorStop(1, "rgba(50,65,80,0.03)");
    ctx.fillStyle = fade;
    ctx.fill(area);
    ctx.strokeStyle = SIGNAL;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = "round";
    ctx.stroke(line);
    ctx.beginPath();
    ctx.arc(x(n - 1), y(n - 1), 2.5, 0, Math.PI * 2);
    ctx.fillStyle = SIGNAL;
    ctx.fill();
  }

  private axes: HTMLCanvasElement | null = null;

  attachAxes(canvas: HTMLCanvasElement | null) {
    this.axes = canvas;
    this.dirty = true;
  }

  // Project the three world basis vectors with the same camera rotation as the molecule.
  private drawAxes() {
    const ctx = this.axes?.getContext("2d");
    if (!ctx) return;
    const m = this.camera.matrixWorldInverse.elements;
    ctx.setTransform(2, 0, 0, 2, 80, 80);
    ctx.clearRect(-40, -40, 80, 80);
    ctx.lineWidth = 1.6;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "600 11px system-ui";
    for (const i of [0, 4, 8].sort((a, b) => m[a + 2] - m[b + 2])) {
      const x = m[i], y = -m[i + 1];
      const color = ["#954e47", "#496754", "#455f86"][i / 4];
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(24 * x, 24 * y);
      ctx.stroke();
      if (Math.hypot(x, y) > 0.32) ctx.fillText("XYZ"[i / 4], 33 * x, 33 * y);
    }
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // ------------------------------------------------------------------ scale bar

  attachInstruments(view: ValenceScene["instrumentView"]) {
    this.instrumentView = view;
    this.pointer = null;
    this.dirty = true;
  }

  /** Unproject onto the target plane, unless the picking ray hits an actual atom.
   * The ruler axes stay in screen space even when the molecule rotates. */
  private readPointer() {
    const view = this.instrumentView;
    if (!view) return;
    const isSketch = this.flat && !this.latticeOn;
    const atom = (i: number, x?: number, y?: number) => {
      const symbol = this.info(this.views.elements[i]).sym;
      view.point(`${symbol}${i + 1}`, this.pos(i), x, y);
    };
    if (this.pointer) {
      const r = this.dom.getBoundingClientRect();
      const x = this.pointer.x - r.left, y = this.pointer.y - r.top;
      if (x >= 0 && y >= 0 && x < r.width && y < r.height) {
        const ray = this.ray(this.pointer.x, this.pointer.y);
        const hit = this.latticeOn ? -1 : this.pickAtom(ray);
        if (hit >= 0) return atom(hit, x, y);
        if (isSketch) return view.point("Sketch", this.onGrid(ray), x, y);
        const normal = this.camera.getWorldDirection(new THREE.Vector3());
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, this.controls.target);
        return view.point("Focus plane", ray.intersectPlane(plane, new THREE.Vector3()), x, y);
      }
    }
    // A tap or a table selection stays readable after the pointer leaves the canvas.
    if (!this.latticeOn && this.selAtom >= 0 && this.selAtom < this.views.atoms) return atom(this.selAtom);
    view.point("View centre", this.controls.target);
  }

  attachScale(el: HTMLElement | null) {
    this.scaleEl = el;
    this.dirty = true;
  }

  /** A true length at the depth of the molecule's centre, in a round number of angstroms. */
  private drawScale() {
    const el = this.scaleEl;
    const dist = this.camera.position.distanceTo(this.controls.target);
    const px = this.dom.clientHeight / (2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    if (this.flat) this.tagLayer.style.setProperty("--atom", `${THREE.MathUtils.clamp(px * 0.3, 13, 34).toFixed(1)}px`);
    // Share a 1–2–5 interval with the shader, even when the ruler is hidden.
    const graph = this.gridStrength !== 0 && (!this.flat || this.latticeOn);
    const minWidth = graph || this.instrumentView ? 82 : 44;
    const target = minWidth / px;
    const unit = 10 ** Math.floor(Math.log10(target));
    const len = Number(((target <= unit ? 1 : target <= 2 * unit ? 2 : target <= 5 * unit ? 5 : 10) * unit).toPrecision(2));
    const width = len * px;
    this.studio.setGridSpacing(width);
    this.instrumentView?.scale(this.dom.clientWidth, this.dom.clientHeight, width, len);
    if (!el) return;
    el.dataset.graph = String(graph);
    el.style.width = `${width.toFixed(1)}px`;
    const text = `${len} Å`;
    if (el.dataset.label !== text) el.dataset.label = text;
  }

  private traceFloor(): number {
    let lo = Infinity;
    for (let i = 0; i < this.traceLen; i++) lo = Math.min(lo, this.trace[i]);
    return lo;
  }

  // ------------------------------------------------------------------ test hook

  /** Read-only probes for the Playwright acceptance tests (window.__valence). */
  private installTestHook() {
    const e = this.engine;
    const hook = {
      ready: true,
      atomCount: () => e.atom_count(),
      isFlat: () => e.is_flat(),
      settled: () => e.settled(),
      energy: () => e.energy(),
      smiles: () => e.smiles(),
      pointGroup: () => e.point_group(),
      element: (i: number) => (this.views.refresh(), this.views.elements[i]),
      neighbors: (i: number) => Array.from(e.neighbors(i)),
      angle: (a: number, b: number, c: number) => e.measure_angle(a, b, c),
      dihedral: (a: number, b: number, c: number, d: number) => e.measure_dihedral(a, b, c, d),
      summary: () => JSON.parse(e.summary()),
      /** Atom positions, flattened xyz. */
      positions: () => (this.views.refresh(), Array.from(this.views.positions)),
      view: () => this.view,
      selected: () => this.selAtom,
      latticeOn: () => this.latticeOn,
      pose: () => this.cameraPose(),
      /** Client coordinates of an atom's centre. */
      project: (i: number) => {
        if (this.views.refresh()) this.rebind();
        const s = this.screen(this.pos(i));
        const r = this.dom.getBoundingClientRect();
        return { x: s.x + r.left, y: s.y + r.top, visible: s.visible };
      },
      /** Index of the atom a click at these client coordinates would hit (-1 for none). */
      atomAt: (x: number, y: number) => {
        if (this.views.refresh()) this.rebind();
        return this.pickAtom(this.ray(x, y));
      },
      /** Client coordinates of a spot on the canvas with no atom or bond under it. */
      emptySpot: () => {
        const r = this.dom.getBoundingClientRect();
        for (const [fx, fy] of [
          [0.5, 0.5],
          [0.42, 0.4],
          [0.6, 0.6],
          [0.5, 0.7],
          [0.4, 0.62],
        ]) {
          const x = r.left + r.width * fx;
          const y = r.top + r.height * fy;
          const ray = this.ray(x, y);
          if (this.pickAtom(ray) < 0 && this.pickBond(ray) < 0) return { x, y };
        }
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
      },
    };
    (window as unknown as Record<string, unknown>).__valence = hook;
  }
}
