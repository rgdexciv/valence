// The stage's side of presenting: show a pairing QR code, accept one controller, and apply
// everything it sends to this screen's own engine.
//
// Pairing keys are single use. The QR code carries a pairing secret; the first phone to say
// hello on it is given a fresh session secret and the pairing secret is dropped, so a photo
// of the QR code taken later is worthless. Pressing P shows a new code; the next phone to
// pair takes over and the previous one is told to stop.

import { create } from "zustand";
import { applyStage, getScene, loadSmiles, setView, toggleDipole, useWorkspace, notify, stageAct, stageFollow, stageOp, stageRest, stageSnapshot, tryRest } from "@/store/workspace";
import { fromBase64Url, randomBytes, randomId, textToFloats, toBase64Url } from "./bytes";
import { keepAwake, readJson, writeJson } from "./device";
import { type Carrier, type Envelope, Link } from "./link";
import { DEFAULT_STAGE, VIEWS, isInt, isNum, isObj, isStr, parseCustom, parsePose, parseSelection, parseSnapshot, parseStagePatch, parseTitle, validOp } from "./protocol";

export type StagePhase = "starting" | "pairing" | "connecting" | "live" | "offline";

interface StageState {
  phase: StagePhase;
  /** The link a phone opens to pair; null while no code is on show. */
  pairUrl: string | null;
  controller: string | null;
  carrier: Carrier;
  brokers: number;
  /** Loopback previews use the public workbench because phones cannot open localhost. */
  loopback: boolean;
  local: boolean;
  localUrl: string | null;
  error: string | null;
}

export const useStage = create<StageState>(() => ({
  phase: "starting",
  pairUrl: null,
  controller: null,
  carrier: "none",
  brokers: 0,
  loopback: false,
  local: false,
  localUrl: null,
  error: null,
}));

export const PREVIEW = { ...DEFAULT_STAGE, ground: "grid", camera: "turntable", spin: 0.7 } as const;
const set = useStage.setState;
const SAVED = "valence-stage-session";

interface Session {
  secret: Uint8Array;
  link: Link;
  /** Device that paired; null until its first hello. */
  device: string | null;
  /** The controller's current link id, pinned once it answers a fresh nonce. */
  peer: string | null;
  /** The nonce handed to each controller link that said hello; a snapshot must echo its own. */
  nonces: Map<string, string>;
  lastSeen: number;
  directTries: number;
}

interface Pairing {
  links: Link[];
  /** The device this code was handed to, and its session secret (resent if the welcome is lost). */
  welcomed: { dev: string; s: string; link: Link } | null;
}

let pairing: Pairing | null = null;
let session: Session | null = null;
let timers: ReturnType<typeof setInterval>[] = [];
let releaseWake: (() => void) | null = null;
let started = false;
let retryCode: ReturnType<typeof setTimeout> | undefined;

export function startStage() {
  if (started) return;
  started = true;
  releaseWake = keepAwake();
  window.addEventListener("hashchange", reopenLocalStage);
  const host = window.location.hostname;
  set({ ...useStage.getInitialState(), loopback: host === "localhost" || host === "127.0.0.1" || host === "[::1]" });

  if (!window.isSecureContext || !crypto.subtle) {
    set({ error: "Open Stage over HTTPS to connect a presenter." });
    return;
  }
  const local = /(?:^#|&)local=([A-Za-z0-9_-]{22})(?:&|$)/.exec(window.location.hash)?.[1];
  if (local) {
    history.replaceState(null, "", window.location.pathname);
    writeJson(SAVED, { secret: local, local: true }, "session");
  }
  const saved = readJson<{ secret: string; device?: string; local?: boolean }>(SAVED, "session");
  const key = local ?? saved?.secret;
  if (key && /^[A-Za-z0-9_-]{22}$/.test(key)) {
    // Give the existing presenter a chance to reconnect before advertising another code.
    const sameBrowser = !!local || !!saved?.local;
    set({ local: sameBrowser, phase: "connecting" });
    void openSession(fromBase64Url(key), saved?.device ?? null, sameBrowser ? "local" : "relay");
  } else {
    void openPairing();
  }

  timers.push(
    setInterval(() => {
      tryRest();
      const s = session;
      if (!s || !s.peer) return;
      const quiet = Date.now() - s.lastSeen;
      const phase = useStage.getState().phase;
      if (quiet > 12000 && phase === "live") set({ phase: "offline" });
    }, 250),
  );
}

// Opening the named projector window again can be a fragment-only navigation.
function reopenLocalStage() {
  if (!/^#local=[A-Za-z0-9_-]{22}$/.test(window.location.hash)) return;
  stopStage();
  resetPreview();
  startStage();
}

export function stopStage() {
  window.removeEventListener("hashchange", reopenLocalStage);
  timers.forEach(clearInterval);
  timers = [];
  clearTimeout(retryCode);
  closePairing();
  session?.link?.close();
  session = null;
  releaseWake?.();
  releaseWake = null;
  started = false;
}

/** Show a fresh pairing code (key P). The current controller keeps control until another pairs. */
export async function openPairing() {
  if (!started || useStage.getState().error) return;
  closePairing();
  const secret = randomBytes(16);
  const p: Pairing = { links: [], welcomed: null };
  // Track the invitation before either asynchronous link opens. A second P or a
  // reconnect can retire it while just one of its two listeners is ready.
  pairing = p;
  // Both entry points spend the same invitation. Local teaching needs no relay.
  const listen = async (mode: Link["mode"]) => {
    const link = await Link.open(secret, "stage", mode, {
      message: (e) => onPairingMessage(p, link, e),
      gap: () => {},
      status: (st) => {
        if (mode === "relay" && pairing === p && !session?.peer) {
          set({ carrier: st.carrier, brokers: st.brokers });
        }
      },
    });
    if (pairing !== p) link.close();
    else p.links.push(link);
  };
  const localAvailable = typeof BroadcastChannel !== "undefined";
  await listen("relay");
  if (pairing !== p) return;
  if (localAvailable) await listen("local");
  if (pairing !== p) return;
  const key = toBase64Url(secret);
  const origin = useStage.getState().loopback ? "https://valence-rho-eight.vercel.app" : window.location.origin;
  set({
    pairUrl: `${origin}/#pair=${key}`,
    localUrl: localAvailable ? `/#pairLocal=${key}` : null,
    ...(session?.peer ? {} : { phase: "pairing", local: false }),
  });
}

function closePairing() {
  const p = pairing;
  pairing = null;
  set({ pairUrl: null, localUrl: null });
  // the code is spent; the link stays a few seconds so a lost welcome can be sent again
  for (const link of p?.links ?? []) {
    if (link === p?.welcomed?.link) setTimeout(() => link.close(), 6000);
    else link.close();
  }
}

function onPairingMessage(p: Pairing, link: Link, e: Envelope) {
  if (e.t !== "hello") return;
  const d = e.d;
  if (!isObj(d) || !isStr(d.dev, 40) || !isStr(d.name, 80)) return;
  if (p.welcomed) {
    if (p.welcomed.link === link && p.welcomed.dev === d.dev) link.sendTo(e.i, "welcome", { s: p.welcomed.s });
    return;
  }
  if (pairing !== p) return;
  const secret = randomBytes(16);
  p.welcomed = { dev: d.dev, s: toBase64Url(secret), link };
  link.sendTo(e.i, "welcome", { s: p.welcomed.s });
  closePairing();
  // the previous controller, if any, is told to stop
  if (session) {
    if (session.peer) session.link.send("bye", { reason: "replaced" });
    const old = session.link;
    setTimeout(() => old?.close(), 1500);
    session = null;
    resetPreview();
  }
  void openSession(secret, d.dev, link.mode);
  set({ phase: "connecting", local: link.mode === "local", controller: d.name });
}

async function openSession(secret: Uint8Array, device: string | null, mode: "relay" | "local") {
  const s: Session = { secret, link: null as unknown as Link, device, peer: null, nonces: new Map(), lastSeen: 0, directTries: 0 };
  session = s;
  clearTimeout(retryCode);
  retryCode = setTimeout(() => {
    if (session === s && !s.peer && !pairing) void openPairing();
  }, 12000);
  s.link = await Link.open(secret, "stage", mode, {
    message: (e) => onSessionMessage(s, e),
    gap: (sender) => {
      if (sender === s.peer) askForSnapshot(s);
    },
    status: (st) => {
      if (session === s && (!pairing || s.peer)) set({ carrier: st.carrier, brokers: st.brokers });
      // a direct channel that dropped is offered again, a few times
      if (session === s && mode === "relay" && st.carrier === "relay" && s.peer && s.directTries < 4) {
        s.directTries++;
        setTimeout(() => {
          if (session === s) void s.link.offerDirect();
        }, 4000 * s.directTries);
      }
    },
  });
  if (session !== s) {
    s.link.close();
    return;
  }
  writeJson(SAVED, { secret: toBase64Url(secret), device, local: mode === "local" }, "session");
  // ask whoever holds this session for the full picture (a reload, or a local window opening)
  askForSnapshot(s);
  const again = setInterval(() => {
    if (session !== s || s.peer) clearInterval(again);
    else askForSnapshot(s);
  }, 2000);
  timers.push(again);
}

/**
 * Ask for the full picture. The pinned controller answers with a snapshot; before one is pinned
 * (a reload, a local window opening) the call goes to anyone with the key, and the controller
 * answers with a hello, which starts a fresh handshake.
 */
function askForSnapshot(s: Session) {
  if (s.peer) s.link.send("resync", {});
  else s.link.broadcast("resync", {});
}

function onSessionMessage(s: Session, e: Envelope) {
  if (session !== s) return;
  const d = e.d;
  if (e.t === "hello") {
    if (!isObj(d) || !isStr(d.dev, 40) || !isStr(d.name, 80)) return;
    // the session key was handed to one device; anything else holding it is ignored
    if (s.device && d.dev !== s.device) return;
    s.device = d.dev;
    writeJson(SAVED, { secret: toBase64Url(s.secret), device: s.device, local: s.link.mode === "local" }, "session");
    set({ controller: d.name });
    // a replayed hello only earns a nonce for a link that is gone; it cannot unseat the controller
    const nonce = randomId(12);
    s.nonces.delete(e.i);
    s.nonces.set(e.i, nonce);
    if (s.nonces.size > 4) s.nonces.delete(s.nonces.keys().next().value as string);
    s.link.sendTo(e.i, "ready", { nonce, w: window.innerWidth, h: window.innerHeight });
    return;
  }
  const directed = e.r === s.link.id;
  if (e.t === "snap") {
    // from the pinned controller, or from a link answering the nonce it was just given
    if (!directed || !isObj(d) || (e.i !== s.peer && (!isStr(d.nonce, 64) || s.nonces.get(e.i) !== d.nonce))) return;
    const snap = parseSnapshot(d);
    if (!snap) return;
    try {
      stageSnapshot(snap);
    } catch (err) {
      notify(String(err), "error");
      return;
    }
    s.nonces.delete(e.i);
    s.peer = e.i;
    s.link.to = e.i;
    s.lastSeen = Date.now();
    const first = useStage.getState().phase !== "live";
    clearTimeout(retryCode);
    set({ phase: "live", local: s.link.mode === "local", ...s.link.status });
    if (first) closePairing();
    if (first && s.link.mode === "relay") {
      s.directTries = 0;
      setTimeout(() => {
        if (session === s) void s.link.offerDirect();
      }, 400);
    }
    return;
  }
  // everything else only from the pinned controller link, addressed to this one
  if (e.i !== s.peer || !directed) return;
  s.lastSeen = Date.now();
  if (useStage.getState().phase === "offline") set({ phase: "live" });
  switch (e.t) {
    case "batch":
      if (isObj(d) && Array.isArray(d.items)) applyBatch(s, d.items);
      break;
    case "cam": {
      const pose = parsePose(d);
      if (pose) stageFollow(pose);
      break;
    }
    case "ping":
      if (isObj(d) && isNum(d.ts, 0, 1e13)) s.link.send("pong", { ts: d.ts }, true);
      break;
    case "rtc":
      void s.link.rtc(d);
      break;
    case "bye":
      endSession(s);
      break;
  }
}

function endSession(s: Session, tell = false) {
  if (session !== s) return;
  session = null;
  if (tell && s.peer) {
    s.link.send("bye", { reason: "ended" });
    setTimeout(() => s.link.close(), 600);
  } else s.link.close();
  writeJson(SAVED, null, "session");
  resetPreview();
  set({ phase: "pairing", local: false, controller: null, carrier: "none", brokers: 0 });
  void openPairing();
}

/** Let the room recover if the controller was closed or lost while blanked. */
export function returnToPairing() {
  if (session) endSession(session, true);
}

function resetPreview() {
  // Never leave a student's screen blank or expose the previous lesson behind a new code.
  applyStage(PREVIEW);
  if (useWorkspace.getState().showDipole) toggleDipole();
  setView("sticks");
  loadSmiles("C1CCOC1", true, { name: "Tetrahydrofuran", formula: "C4H8O" });
}

function applyBatch(s: Session, items: unknown[]) {
  if (items.length > 2000) return;
  for (const it of items) {
    if (!Array.isArray(it)) continue;
    try {
      if (it[0] === "o") {
        if (validOp(it[1], it[2])) stageOp(it[1] as string, it[2]);
      } else if (it[0] === "a") {
        const act = parseAct(it[1], it[2]);
        if (act) stageAct(act.k, act.d);
      } else if (it[0] === "p") {
        const xyz = typeof it[1] === "string" ? textToFloats(it[1], 3 * 4000) : null;
        if (xyz && isInt(it[2], -(2 ** 31), 2 ** 31)) stageRest(xyz, it[2]);
      }
    } catch {
      // this screen could not follow (it may have missed a message): start again from a snapshot
      askForSnapshot(s);
      return;
    }
  }
}

function parseAct(k: unknown, d: unknown): { k: string; d: Record<string, unknown> } | null {
  if (typeof k !== "string" || !isObj(d)) return null;
  switch (k) {
    case "view":
      return VIEWS.includes(d.v as never) ? { k, d: { v: d.v } } : null;
    case "dipole":
      return typeof d.on === "boolean" ? { k, d: { on: d.on } } : null;
    case "orbital":
      if ((d.kind !== "mo" && d.kind !== "atomic") || !isInt(d.n, 1, 7) || !isInt(d.l, 0, 6) || !isInt(d.m, -6, 6) || !isInt(d.offset, -200, 200)) return null;
      if (d.atom !== null && d.atom !== undefined && !isInt(d.atom, 0, 1e5)) return null;
      return { k, d: { kind: d.kind, n: d.n, l: d.l, m: d.m, offset: d.offset, atom: d.atom ?? null } };
    case "lattice": {
      if (d.patch === null) return { k, d: { patch: null } };
      const p = d.patch;
      if (!isObj(p)) return null;
      const patch: Record<string, unknown> = {};
      if (p.kind !== undefined) {
        if (!isStr(p.kind, 16)) return null;
        patch.kind = p.kind;
      }
      for (const key of ["elA", "elB"] as const) {
        if (p[key] !== undefined) {
          if (!isInt(p[key], 1, 65535)) return null;
          patch[key] = p[key];
        }
      }
      if (p.a !== undefined) {
        if (!isNum(p.a, 0.5, 20)) return null;
        patch.a = p.a;
      }
      if (p.n !== undefined) {
        if (!isInt(p.n, 1, 6)) return null;
        patch.n = p.n;
      }
      return { k, d: { patch } };
    }
    case "frame":
      return { k, d: {} };
    case "select": {
      const sel = parseSelection(d);
      return sel ? { k, d: sel } : null;
    }
    case "title": {
      const title = parseTitle(d.title);
      return title === undefined ? null : { k, d: { title } };
    }
    case "stage":
      return { k, d: { patch: parseStagePatch(d.patch) } };
    case "element": {
      const def = parseCustom(d.def);
      return def ? { k, d: { def } } : null;
    }
  }
  return null;
}

/** Key P: show a code for another phone, or hide it again while presenting. */
export function togglePairing() {
  if (pairing && session?.peer) closePairing();
  else void openPairing();
}

/** For the stage's own keyboard: frame the molecule and let the controller steer again later. */
export function stageFrame() {
  getScene()?.follow(null);
  getScene()?.frame(true);
}
